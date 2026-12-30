import type { SrtCue, SubtitleStyleConfig } from '../types/recap';

export function formatSrtTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const totalMs = Math.round(safe * 1000);
  const hours = Math.floor(totalMs / 3600000);
  const minutes = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function formatAssTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const totalCs = Math.round(safe * 100);
  const hours = Math.floor(totalCs / 360000);
  const minutes = Math.floor((totalCs % 360000) / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;

  return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatDisplayDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds) : 0;
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function buildSrtContent(cues: SrtCue[]): string {
  return cues
    .map((cue, idx) => {
      const start = formatSrtTime(cue.startSec);
      const end = formatSrtTime(Math.max(cue.startSec + 0.5, cue.endSec));
      return `${idx + 1}\n${start} --> ${end}\n${cue.text.trim()}`;
    })
    .join('\n\n')
    .concat('\n');
}

function hexToAssColor(hex: string, alphaHex = '00'): string {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `&H${alphaHex}FFFFFF`;
  }
  const r = clean.slice(0, 2).toUpperCase();
  const g = clean.slice(2, 4).toUpperCase();
  const b = clean.slice(4, 6).toUpperCase();
  return `&H${alphaHex}${b}${g}${r}`;
}

/**
 * Generates a styled SubStation Alpha (.ass) subtitle file embedding the user's chosen
 * Myanmar text color, outline color, background box opacity, font size, and bold setting.
 */
/**
 * Balances long Burmese subtitle lines cleanly into at most 2 lines without splitting
 * combining vowel/medial diacritics away from their base consonant.
 */
export function wrapBurmeseTwoLines(raw: string, maxCharsPerLine = 26): string {
  const clean = raw.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxCharsPerLine) return clean;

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
      if (dist < bestDist) {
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

/**
 * Splits a subtitle line into natural spoken karaoke tokens without breaking Myanmar
 * combining marks (U+102B..U+103E), asat (U+103A), or virama stacks (U+1039).
 * Space-delimited languages stay word-by-word; unspaced Burmese splits into smooth 2-3 syllable beats.
 */
export function splitBurmeseKaraokeTokens(raw: string): string[] {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const spaceWords = clean.split(' ').filter(Boolean);
  if (spaceWords.length >= 2) {
    return spaceWords;
  }

  // Segment Burmese text into syllable-like clusters that keep diacritics attached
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
      // Keep consonant + trailing asat attached as a single closed syllable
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

  // Group into comfortable 2-cluster spoken beats (max ~8 tokens per cue line)
  const groupSize = clusters.length > 16 ? 3 : 2;
  const beats: string[] = [];
  for (let i = 0; i < clusters.length; i += groupSize) {
    beats.push(clusters.slice(i, i + groupSize).join(''));
  }
  return beats.length > 0 ? beats : [clean];
}

export function buildAssContent(cues: SrtCue[], style: SubtitleStyleConfig): string {
  const karaokeOn = Boolean(style.karaoke);
  const primary = karaokeOn
    ? hexToAssColor(style.karaokeColor || '#FFEA00', '00')
    : hexToAssColor(style.textColor, '00');
  const secondary = karaokeOn ? hexToAssColor(style.textColor, '00') : '&H000000FF';
  const outline = hexToAssColor(style.outlineColor, '00');
  const borderStyle = style.bgMode === 'none' ? 1 : 3;
  const backColor =
    style.bgMode === 'solid'
      ? '&H00000000'
      : style.bgMode === 'gold'
        ? '&H55103B61'
        : '&H70000000';
  const boldFlag = style.bold ? -1 : 0;
  const assFontSize = Math.round(style.fontSize * 2.1);

  const header = [
    '[Script Info]',
    'Title: Mini Recap Burmese Subtitles',
    'ScriptType: v4.00+',
    'PlayResX: 1920',
    'PlayResY: 1080',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,Noto Sans Myanmar,${assFontSize},${primary},${secondary},${outline},${backColor},${boldFlag},0,0,0,100,100,0,0,${borderStyle},${style.outlineWidth},0,2,80,80,90,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const events = cues.map((cue) => {
    const startSec = Math.max(0, cue.startSec);
    const endSec = Math.max(startSec + 0.5, cue.endSec);
    const start = formatAssTime(startSec);
    const end = formatAssTime(endSec);
    const wrapped = cue.text.includes('\n') ? cue.text : wrapBurmeseTwoLines(cue.text, 28);
    if (karaokeOn) {
      const hasSpaces = /\s+/.test(cue.text.trim());
      const tokens = splitBurmeseKaraokeTokens(cue.text);
      if (tokens.length > 1) {
        const totalCs = Math.max(10, Math.round((endSec - startSec) * 100));
        const perCs = Math.max(5, Math.floor(totalCs / tokens.length));
        const remCs = Math.max(0, totalCs - perCs * tokens.length);
        const kText = tokens
          .map((tok, idx) => {
            const cs = perCs + (idx === tokens.length - 1 ? remCs : 0);
            return `{\\kf${cs}}${tok}`;
          })
          .join(hasSpaces ? ' ' : '');
        const popTag = style.karaokePop !== false ? '{\\fscx92\\fscy92\\t(0,120,\\fscx100\\fscy100)}' : '';
        return `Dialogue: 0,${start},${end},Default,,0,0,0,,${popTag}${kText}`;
      }
    }
    const safeText = wrapped.replace(/\r?\n/g, '\\N').trim();
    return `Dialogue: 0,${start},${end},Default,,0,0,0,,${safeText}`;
  });

  return [...header, ...events].join('\n') + '\n';
}

export function scaleCuesBySpeed(cues: SrtCue[], speed: number): SrtCue[] {
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
  if (Math.abs(safeSpeed - 1) < 0.001) return cues;
  return cues.map((cue, idx) => {
    const startSec = Number((cue.startSec / safeSpeed).toFixed(2));
    const endSec = Number(Math.max(startSec + 0.4, cue.endSec / safeSpeed).toFixed(2));
    return { ...cue, index: idx + 1, startSec, endSec };
  });
}

export function buildCuesFromParts(
  parts: Array<{ startSec: number; endSec: number; text: string }>
): SrtCue[] {
  const allCues: SrtCue[] = [];
  for (const part of parts) {
    const clean = part.text.trim();
    if (!clean) continue;
    const sentences = clean
      .split(/\n+|(?<=[။?!])/u)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (sentences.length === 0) continue;

    const partDuration = Math.max(4, part.endSec - part.startSec);
    const totalChars =
      sentences.reduce((sum, s) => sum + Math.max(8, s.length), 0) || 1;
    let cursor = part.startSec;

    sentences.forEach((sentence, idx) => {
      const slice = Math.max(1.2, (Math.max(8, sentence.length) / totalChars) * partDuration);
      const startSec = Number(cursor.toFixed(2));
      const endSec =
        idx === sentences.length - 1
          ? Number(Math.max(startSec + 0.8, part.endSec).toFixed(2))
          : Number(Math.min(part.endSec, cursor + slice).toFixed(2));
      cursor = endSec;
      allCues.push({
        index: allCues.length + 1,
        startSec,
        endSec: Math.max(startSec + 0.6, endSec),
        text: sentence,
      });
    });
  }
  return allCues;
}

export function safeDownloadFilename(title: string, ext = 'srt'): string {
  const cleaned = title
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return `${cleaned || 'mini-recap'}-burmese.${ext}`;
}

export function triggerSrtDownload(srtContent: string, title: string): void {
  const blob = new Blob([`\uFEFF${srtContent}`], {
    type: 'application/x-subrip;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeDownloadFilename(title, 'srt');
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function triggerAssDownload(
  cues: SrtCue[],
  title: string,
  style: SubtitleStyleConfig
): void {
  const assContent = buildAssContent(cues, style);
  const blob = new Blob([`\uFEFF${assContent}`], {
    type: 'text/plain;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeDownloadFilename(title, 'ass');
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function subtitleTextShadow(style: SubtitleStyleConfig): string {
  const w = Math.max(0, Math.min(4, style.outlineWidth));
  if (w === 0 || style.outlineColor === 'none') return 'none';
  const c = style.outlineColor;
  return `${w}px ${w}px 0 ${c}, -${w}px -${w}px 0 ${c}, ${w}px -${w}px 0 ${c}, -${w}px ${w}px 0 ${c}, 0 2px 6px rgba(0,0,0,0.6)`;
}

export function subtitleBgClass(mode: SubtitleStyleConfig['bgMode']): string {
  if (mode === 'solid') return 'bg-black';
  if (mode === 'gold') return 'bg-[#3d2a08]/85';
  if (mode === 'semi') return 'bg-black/65';
  return 'bg-transparent';
}

export function shiftCues(cues: SrtCue[], deltaSec: number): SrtCue[] {
  return cues.map((cue, idx) => {
    const startSec = Math.max(0, Number((cue.startSec + deltaSec).toFixed(2)));
    const duration = Math.max(0.4, cue.endSec - cue.startSec);
    const endSec = Number((startSec + duration).toFixed(2));
    return { ...cue, index: idx + 1, startSec, endSec };
  });
}

export function buildDualSrtContent(cues: SrtCue[]): string {
  return cues
    .map((cue, idx) => {
      const start = formatSrtTime(cue.startSec);
      const end = formatSrtTime(Math.max(cue.startSec + 0.5, cue.endSec));
      const top = (cue.originalText || '').trim();
      const bottom = cue.text.trim();
      const body = top && top !== bottom ? `${top}\n${bottom}` : bottom;
      return `${idx + 1}\n${start} --> ${end}\n${body}`;
    })
    .join('\n\n')
    .concat('\n');
}

export function buildDualAssContent(cues: SrtCue[], style: SubtitleStyleConfig): string {
  const primary = hexToAssColor(style.textColor, '00');
  const outline = hexToAssColor(style.outlineColor, '00');
  const borderStyle = style.bgMode === 'none' ? 1 : 3;
  const backColor =
    style.bgMode === 'solid'
      ? '&H00000000'
      : style.bgMode === 'gold'
        ? '&H55103B61'
        : '&H70000000';
  const boldFlag = style.bold ? -1 : 0;
  const assFontSize = Math.round(style.fontSize * 2.1);
  const topFontSize = Math.max(24, Math.round(assFontSize * 0.72));

  const header = [
    '[Script Info]',
    'Title: Mini Recap Dual Subtitles',
    'ScriptType: v4.00+',
    'PlayResX: 1920',
    'PlayResY: 1080',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Burmese,Noto Sans Myanmar,${assFontSize},${primary},&H000000FF,${outline},${backColor},${boldFlag},0,0,0,100,100,0,0,${borderStyle},${style.outlineWidth},0,2,80,80,72,1`,
    `Style: Original,Plus Jakarta Sans,${topFontSize},&H00FFFFFF,&H000000FF,&H00000000,&H60000000,0,0,0,0,100,100,0,0,1,2,0,2,80,80,${78 + Math.round(assFontSize * 1.45)},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const events: string[] = [];
  for (const cue of cues) {
    const start = formatAssTime(cue.startSec);
    const end = formatAssTime(Math.max(cue.startSec + 0.5, cue.endSec));
    const safeMm = cue.text.replace(/\r?\n/g, '\\N').trim();
    const safeOrig = (cue.originalText || '').replace(/\r?\n/g, '\\N').trim();
    if (safeOrig && safeOrig !== safeMm) {
      events.push(`Dialogue: 0,${start},${end},Original,,0,0,0,,${safeOrig}`);
    }
    events.push(`Dialogue: 1,${start},${end},Burmese,,0,0,0,,${safeMm}`);
  }

  return [...header, ...events].join('\n') + '\n';
}

export function triggerDualSrtDownload(cues: SrtCue[], title: string): void {
  const srtContent = buildDualSrtContent(cues);
  const blob = new Blob([`\uFEFF${srtContent}`], {
    type: 'application/x-subrip;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeDownloadFilename(`${title}-dual`, 'srt');
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function triggerDualAssDownload(
  cues: SrtCue[],
  title: string,
  style: SubtitleStyleConfig
): void {
  const assContent = buildDualAssContent(cues, style);
  const blob = new Blob([`\uFEFF${assContent}`], {
    type: 'text/plain;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeDownloadFilename(`${title}-dual`, 'ass');
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Splits subtitle cues so each on-screen cue displays at most `maxWords` chunks.
 * Works naturally for both space-separated English/Thai and long Myanmar lines.
 */
export function rechunkCuesByWords(cues: SrtCue[], maxWords: number): SrtCue[] {
  const limit = Math.max(2, Math.min(20, Math.round(maxWords || 7)));
  const out: SrtCue[] = [];
  for (const cue of cues) {
    const clean = cue.text.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const words = clean.split(' ').filter(Boolean);
    const dur = Math.max(0.6, cue.endSec - cue.startSec);

    if (words.length > 1) {
      if (words.length <= limit) {
        out.push({ ...cue, index: out.length + 1, text: clean });
        continue;
      }
      const chunks: string[] = [];
      for (let i = 0; i < words.length; i += limit) {
        chunks.push(words.slice(i, i + limit).join(' '));
      }
      const slice = dur / chunks.length;
      chunks.forEach((txt, idx) => {
        const startSec = Number((cue.startSec + idx * slice).toFixed(2));
        const endSec = Number(
          (idx === chunks.length - 1 ? cue.endSec : cue.startSec + (idx + 1) * slice).toFixed(2)
        );
        out.push({
          index: out.length + 1,
          startSec,
          endSec: Math.max(startSec + 0.4, endSec),
          text: txt,
          originalText: cue.originalText,
        });
      });
    } else {
      // Myanmar sentences without spaces: split by character cluster target (~5 chars per "word")
      const chars = Array.from(clean);
      const charCap = limit * 6;
      if (chars.length <= charCap) {
        out.push({ ...cue, index: out.length + 1, text: clean });
        continue;
      }
      const chunks: string[] = [];
      for (let i = 0; i < chars.length; i += charCap) {
        chunks.push(chars.slice(i, i + charCap).join('').trim());
      }
      const slice = dur / chunks.length;
      chunks.forEach((txt, idx) => {
        if (!txt) return;
        const startSec = Number((cue.startSec + idx * slice).toFixed(2));
        const endSec = Number(
          (idx === chunks.length - 1 ? cue.endSec : cue.startSec + (idx + 1) * slice).toFixed(2)
        );
        out.push({
          index: out.length + 1,
          startSec,
          endSec: Math.max(startSec + 0.4, endSec),
          text: txt,
          originalText: cue.originalText,
        });
      });
    }
  }
  return out;
}
