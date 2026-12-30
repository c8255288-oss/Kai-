export type ThumbnailRatio = '9:16' | '3:4' | '16:9';

export interface ThumbnailSpec {
  ratio: ThumbnailRatio;
  platform: string;
  label: string;
  width: number;
  height: number;
}

export const THUMBNAIL_SPECS: ThumbnailSpec[] = [
  { ratio: '9:16', platform: 'Facebook', label: 'Facebook · 9:16', width: 540, height: 960 },
  { ratio: '3:4', platform: 'TikTok', label: 'TikTok · 3:4', width: 600, height: 800 },
  { ratio: '16:9', platform: 'YouTube', label: 'YouTube · 16:9', width: 960, height: 540 },
];

/**
 * Grabs a crisp representative frame directly from the local video File on-device.
 * No server upload needed.
 */
export async function captureVideoFrameDataUrl(
  file: File,
  preferredSec?: number
): Promise<string | null> {
  if (!file || file.type.startsWith('audio/')) return null;

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = objectUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), 6000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('error'));
      };
    });

    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const targetSec =
      typeof preferredSec === 'number' && Number.isFinite(preferredSec)
        ? Math.max(0.1, Math.min(dur - 0.1, preferredSec))
        : Math.max(0.2, Math.min(dur - 0.2, dur * 0.25));

    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 2500);
      video.onseeked = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.currentTime = targetSec;
    });

    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 720;
    const scale = Math.min(1, 1080 / Math.max(w, h));
    const cw = Math.max(320, Math.round(w * scale));
    const ch = Math.max(240, Math.round(h * scale));

    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, cw, ch);
    return canvas.toDataURL('image/jpeg', 0.88);
  } catch {
    return null;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapThumbLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (ctx.measureText(clean).width <= maxWidth) return [clean];

  const words = clean.split(' ').filter(Boolean);
  if (words.length <= 1) {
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
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

/**
 * Generates a high-contrast social thumbnail PNG on-device for 9:16, 3:4, or 16:9.
 */
export async function renderPlatformThumbnail(
  frameDataUrl: string | null,
  hookText: string,
  ratio: ThumbnailRatio,
  accentColor = '#F5C542'
): Promise<string> {
  const spec = THUMBNAIL_SPECS.find((s) => s.ratio === ratio) || THUMBNAIL_SPECS[0];
  const { width, height } = spec;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Base dark obsidian gradient backdrop
  const baseGrad = ctx.createLinearGradient(0, 0, width, height);
  baseGrad.addColorStop(0, '#12110f');
  baseGrad.addColorStop(0.55, '#1f1b14');
  baseGrad.addColorStop(1, '#0b0a08');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, width, height);

  if (frameDataUrl) {
    const img = await loadImg(frameDataUrl);
    if (img) {
      // Blurred fill background
      ctx.save();
      ctx.filter = 'blur(20px) brightness(0.62)';
      const bgScale = Math.max(width / img.width, height / img.height);
      const bw = img.width * bgScale;
      const bh = img.height * bgScale;
      ctx.drawImage(img, (width - bw) / 2, (height - bh) / 2, bw, bh);
      ctx.restore();

      // Crisp centered foreground frame
      const fgScale =
        ratio === '16:9'
          ? Math.max(width / img.width, height / img.height)
          : Math.min(width / img.width, height / img.height) * 1.02;
      const fw = img.width * fgScale;
      const fh = img.height * fgScale;
      const fy = ratio === '16:9' ? (height - fh) / 2 : (height - fh) / 2 - height * 0.04;
      ctx.drawImage(img, (width - fw) / 2, fy, fw, fh);
    }
  } else {
    // Subtle gold ambient glow when no video frame is present (e.g., audio file)
    const glow = ctx.createRadialGradient(
      width * 0.5,
      height * 0.42,
      20,
      width * 0.5,
      height * 0.42,
      Math.max(width, height) * 0.55
    );
    glow.addColorStop(0, 'rgba(217, 164, 65, 0.35)');
    glow.addColorStop(1, 'rgba(18, 17, 15, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  }

  // Top & bottom cinematic vignette gradients for crisp Burmese readability
  const topGrad = ctx.createLinearGradient(0, 0, 0, height * 0.28);
  topGrad.addColorStop(0, 'rgba(0,0,0,0.68)');
  topGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, width, height * 0.28);

  const botGrad = ctx.createLinearGradient(0, height * 0.52, 0, height);
  botGrad.addColorStop(0, 'rgba(0,0,0,0)');
  botGrad.addColorStop(0.55, 'rgba(0,0,0,0.72)');
  botGrad.addColorStop(1, 'rgba(0,0,0,0.92)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, height * 0.52, width, height * 0.48);

  // Subtle top accent brand rule
  ctx.fillStyle = accentColor;
  ctx.fillRect(width * 0.08, height * 0.055, width * 0.14, Math.max(4, Math.round(height * 0.006)));

  ctx.font = `700 ${Math.round(Math.min(width, height) * 0.036)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(spec.platform.toUpperCase(), width * 0.08, height * 0.072);

  // Bold Burmese hook headline
  const text = hookText.trim() || 'မဖြစ်မနေ ကြည့်သင့်တဲ့ အပိုင်း!';
  const fontSize = Math.round(
    ratio === '16:9' ? height * 0.095 : ratio === '3:4' ? width * 0.082 : width * 0.086
  );
  ctx.font = `800 ${fontSize}px "Noto Sans Myanmar", "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const maxLineW = width * 0.84;
  const lines = wrapThumbLines(ctx, text, maxLineW);
  const lineH = fontSize * 1.32;
  const totalH = lines.length * lineH;
  const startY =
    ratio === '16:9'
      ? height - totalH - height * 0.08 + lineH / 2
      : height * 0.78 - totalH / 2 + lineH / 2;

  lines.forEach((line, idx) => {
    const y = startY + idx * lineH;
    ctx.lineWidth = Math.max(6, Math.round(fontSize * 0.16));
    ctx.strokeStyle = 'rgba(0,0,0,0.92)';
    ctx.lineJoin = 'round';
    ctx.strokeText(line, width / 2, y);
    ctx.fillStyle = idx === 0 ? accentColor : '#FFFFFF';
    ctx.fillText(line, width / 2, y);
  });

  // Thin gold border frame
  ctx.strokeStyle = 'rgba(217,164,65,0.45)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, width - 4, height - 4);

  return canvas.toDataURL('image/png');
}

export function triggerDataUrlDownload(dataUrl: string, filename: string): void {
  if (!dataUrl) return;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export interface BestFrameCandidate {
  id: string;
  timeSec: number;
  dataUrl: string;
  score: number;
  sharpness: number;
}

export type ThumbnailStylePreset = 'cinema-gold' | 'breaking-red' | 'clean-white';

export const THUMBNAIL_STYLE_PRESETS: Array<{
  id: ThumbnailStylePreset;
  label: string;
  hint: string;
}> = [
  { id: 'cinema-gold', label: 'Cinema Gold', hint: 'ရွှေရောင် Movie Recap' },
  { id: 'breaking-red', label: 'Breaking Red', hint: 'အနီရောင် Viral Hook' },
  { id: 'clean-white', label: 'Clean Editorial', hint: 'သန့်ရှင်းပြတ်သား White/Cyan' },
];

function computeFrameQuality(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): { score: number; sharpness: number } {
  const data = ctx.getImageData(0, 0, w, h).data;
  const count = w * h;
  const luma = new Float32Array(count);
  let sumL = 0;
  let sumSat = 0;

  for (let i = 0; i < count; i++) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    luma[i] = l;
    sumL += l;
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    sumSat += maxC > 0 ? (maxC - minC) / maxC : 0;
  }

  const meanL = sumL / Math.max(1, count);
  let varL = 0;
  for (let i = 0; i < count; i++) {
    const d = luma[i] - meanL;
    varL += d * d;
  }
  const contrast = Math.sqrt(varL / Math.max(1, count));
  const avgSat = sumSat / Math.max(1, count);

  // Edge magnitude / sharpness (Sobel-like simple finite differences)
  let edgeSum = 0;
  let edgeCount = 0;
  for (let y = 1; y < h - 1; y += 2) {
    for (let x = 1; x < w - 1; x += 2) {
      const i = y * w + x;
      const gx = Math.abs(luma[i + 1] - luma[i - 1]);
      const gy = Math.abs(luma[i + w] - luma[i - w]);
      edgeSum += gx + gy;
      edgeCount++;
    }
  }
  const sharpness = edgeCount > 0 ? edgeSum / edgeCount : 0;

  // Exposure penalty if frame is nearly black or blown out
  const exposureScore =
    meanL < 22 || meanL > 235
      ? 0.15
      : meanL < 45 || meanL > 210
        ? 0.65
        : 1.0;

  const score =
    (sharpness * 1.45 + contrast * 0.8 + avgSat * 45) * exposureScore;
  return {
    score: Math.round(score),
    sharpness: Math.round(sharpness),
  };
}

/**
 * Samples frames evenly across a local video and selects the top N distinct sharpest,
 * most vibrant, well-exposed shots for viral thumbnails.
 */
export async function pickBestVideoFrames(
  file: File,
  count = 3,
  sampleCount = 12,
  onProgress?: (percent: number) => void
): Promise<BestFrameCandidate[]> {
  if (!file || file.type.startsWith('audio/')) return [];

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = objectUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), 8000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('error'));
      };
    });

    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;

    // Tiny analysis canvas for instant scoring
    const aW = 160;
    const aH = Math.max(90, Math.round((vh / Math.max(1, vw)) * aW));
    const aCanvas = document.createElement('canvas');
    aCanvas.width = aW;
    aCanvas.height = aH;
    const aCtx = aCanvas.getContext('2d', { willReadFrequently: true });

    // Full preview capture canvas
    const scale = Math.min(1, 960 / Math.max(vw, vh));
    const cW = Math.max(320, Math.round(vw * scale));
    const cH = Math.max(180, Math.round(vh * scale));
    const cCanvas = document.createElement('canvas');
    cCanvas.width = cW;
    cCanvas.height = cH;
    const cCtx = cCanvas.getContext('2d');
    if (!aCtx || !cCtx) return [];

    const total = Math.max(count, Math.min(18, sampleCount));
    const candidates: BestFrameCandidate[] = [];

    for (let i = 0; i < total; i++) {
      const frac = 0.06 + (i / Math.max(1, total - 1)) * 0.86;
      const t = Math.max(0.15, Math.min(dur - 0.15, dur * frac));

      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 2500);
        video.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        video.currentTime = t;
      });

      aCtx.drawImage(video, 0, 0, aW, aH);
      const quality = computeFrameQuality(aCtx, aW, aH);

      cCtx.drawImage(video, 0, 0, cW, cH);
      candidates.push({
        id: `bf-${i}`,
        timeSec: Number(t.toFixed(1)),
        dataUrl: cCanvas.toDataURL('image/jpeg', 0.86),
        score: quality.score,
        sharpness: quality.sharpness,
      });

      onProgress?.(Math.round(((i + 1) / total) * 100));
    }

    // Pick top distinct scenes with minimum temporal spacing
    const sorted = [...candidates].sort((a, b) => b.score - a.score);
    const minGap = Math.max(1.2, dur / Math.max(count + 2, 5));
    const picked: BestFrameCandidate[] = [];

    for (const c of sorted) {
      if (picked.every((p) => Math.abs(p.timeSec - c.timeSec) >= minGap)) {
        picked.push(c);
        if (picked.length >= count) break;
      }
    }
    if (picked.length < count) {
      for (const c of sorted) {
        if (!picked.some((p) => p.id === c.id)) {
          picked.push(c);
          if (picked.length >= count) break;
        }
      }
    }

    return picked;
  } catch {
    return [];
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Renders one of 3 high-CTR viral Burmese thumbnail templates on canvas.
 */
export async function renderStyledThumbnail(
  frameDataUrl: string | null,
  hookText: string,
  ratio: ThumbnailRatio,
  stylePreset: ThumbnailStylePreset,
  badgeText = 'အမိုက်စား'
): Promise<string> {
  const spec = THUMBNAIL_SPECS.find((s) => s.ratio === ratio) || THUMBNAIL_SPECS[0];
  const { width, height } = spec;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const theme =
    stylePreset === 'breaking-red'
      ? {
          accent: '#FF4B4B',
          headline1: '#FFE45E',
          headline2: '#FFFFFF',
          border: 'rgba(255,75,75,0.8)',
          tint: 'rgba(130,10,18,0.38)',
          badgeBg: '#E11D48',
          badgeText: '#FFFFFF',
        }
      : stylePreset === 'clean-white'
        ? {
            accent: '#38BDF8',
            headline1: '#FFFFFF',
            headline2: '#7DD3FC',
            border: 'rgba(255,255,255,0.38)',
            tint: 'rgba(8,20,35,0.35)',
            badgeBg: '#0EA5E9',
            badgeText: '#06131E',
          }
        : {
            accent: '#F4CA6E',
            headline1: '#F4CA6E',
            headline2: '#FFFFFF',
            border: 'rgba(230,179,72,0.72)',
            tint: 'rgba(18,14,8,0.32)',
            badgeBg: '#E6B348',
            badgeText: '#0A0B0F',
          };

  // Base dark background
  ctx.fillStyle = '#0A0B0F';
  ctx.fillRect(0, 0, width, height);

  if (frameDataUrl) {
    const img = await loadImg(frameDataUrl);
    if (img) {
      // Blurred fill background for non-matching aspect ratios
      ctx.save();
      ctx.filter = 'blur(22px) brightness(0.55) saturate(1.18)';
      const bgScale = Math.max(width / img.width, height / img.height);
      ctx.drawImage(
        img,
        (width - img.width * bgScale) / 2,
        (height - img.height * bgScale) / 2,
        img.width * bgScale,
        img.height * bgScale
      );
      ctx.restore();

      // Sharp foreground frame with subtle punchy contrast boost
      ctx.save();
      ctx.filter =
        stylePreset === 'breaking-red'
          ? 'contrast(1.12) saturate(1.18)'
          : stylePreset === 'cinema-gold'
            ? 'contrast(1.08) saturate(1.1)'
            : 'contrast(1.05)';
      const fgScale =
        ratio === '16:9'
          ? Math.max(width / img.width, height / img.height)
          : Math.min(width / img.width, height / img.height) * 1.04;
      const fw = img.width * fgScale;
      const fh = img.height * fgScale;
      const fy = ratio === '16:9' ? (height - fh) / 2 : (height - fh) / 2 - height * 0.05;
      ctx.drawImage(img, (width - fw) / 2, fy, fw, fh);
      ctx.restore();
    }
  }

  // Atmospheric gradient overlay
  const botGrad = ctx.createLinearGradient(0, height * 0.44, 0, height);
  botGrad.addColorStop(0, 'rgba(0,0,0,0)');
  botGrad.addColorStop(0.5, theme.tint);
  botGrad.addColorStop(1, 'rgba(5,6,9,0.95)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, height * 0.44, width, height * 0.56);

  const topGrad = ctx.createLinearGradient(0, 0, 0, height * 0.22);
  topGrad.addColorStop(0, 'rgba(0,0,0,0.65)');
  topGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, width, height * 0.22);

  // Top-left viral badge pill
  const cleanBadge = badgeText.trim() || 'အမိုက်စား';
  const badgeFontPx = Math.round(Math.min(width, height) * 0.042);
  ctx.font = `800 ${badgeFontPx}px "Noto Sans Myanmar", "Plus Jakarta Sans", sans-serif`;
  const badgeW = Math.min(width * 0.55, ctx.measureText(cleanBadge).width + badgeFontPx * 1.5);
  const badgeH = Math.round(badgeFontPx * 1.75);
  const bx = Math.round(width * 0.06);
  const by = Math.round(height * 0.05);

  ctx.save();
  ctx.fillStyle = theme.badgeBg;
  ctx.beginPath();
  ctx.roundRect(bx, by, badgeW, badgeH, 10);
  ctx.fill();
  ctx.fillStyle = theme.badgeText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cleanBadge, bx + badgeW / 2, by + badgeH / 2 + 1);
  ctx.restore();

  // Headline text
  const text = hookText.trim() || 'မဖြစ်မနေ ကြည့်သင့်တဲ့ အပိုင်း!';
  const fontSize = Math.round(
    ratio === '16:9' ? height * 0.105 : ratio === '3:4' ? width * 0.088 : width * 0.092
  );
  ctx.font = `900 ${fontSize}px "Noto Sans Myanmar", "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const lines = wrapThumbLines(ctx, text, width * 0.86);
  const lineH = fontSize * 1.32;
  const totalH = lines.length * lineH;
  const startY =
    ratio === '16:9'
      ? height - totalH - height * 0.07 + lineH / 2
      : height * 0.78 - totalH / 2 + lineH / 2;

  if (stylePreset === 'clean-white') {
    ctx.fillStyle = 'rgba(8,12,20,0.72)';
    const boxY = startY - lineH * 0.65;
    ctx.beginPath();
    ctx.roundRect(width * 0.05, boxY, width * 0.9, totalH + lineH * 0.3, 18);
    ctx.fill();
  }

  lines.forEach((line, idx) => {
    const y = startY + idx * lineH;
    ctx.lineWidth = Math.max(7, Math.round(fontSize * 0.18));
    ctx.strokeStyle = 'rgba(0,0,0,0.94)';
    ctx.lineJoin = 'round';
    ctx.strokeText(line, width / 2, y);
    ctx.fillStyle = idx === 0 ? theme.headline1 : theme.headline2;
    ctx.fillText(line, width / 2, y);
  });

  // Crisp outer accent frame
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = stylePreset === 'breaking-red' ? 8 : 5;
  ctx.strokeRect(4, 4, width - 8, height - 8);

  return canvas.toDataURL('image/png');
}
