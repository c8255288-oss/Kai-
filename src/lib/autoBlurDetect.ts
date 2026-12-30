export interface DetectedBlurBand {
  found: boolean;
  heightPct: number;
  bottomPct: number;
  confidence: number;
  sampledFrames: number;
}

/**
 * Detects the horizontal band where hardcoded subtitles sit by sampling
 * several frames across the video and scoring horizontal stroke/edge contrast
 * in the lower half (y = 48%..96%). Runs 100% locally in the browser.
 */
export async function detectSubtitleBlurBand(
  videoFile: File,
  startSec = 0,
  endSec = 0
): Promise<DetectedBlurBand> {
  const url = URL.createObjectURL(videoFile);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.src = url;

  const fallback: DetectedBlurBand = {
    found: false,
    heightPct: 14,
    bottomPct: 6,
    confidence: 0,
    sampledFrames: 0,
  };

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), 8000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('video-error'));
      };
    });

    const dur = Math.max(1, video.duration || 1);
    const s = Math.max(0, Math.min(dur - 0.5, startSec || 0));
    const e = endSec > s + 0.5 ? Math.min(dur, endSec) : dur;
    const span = Math.max(0.5, e - s);

    const sampleFractions = [0.16, 0.34, 0.52, 0.7, 0.86];
    const sampleW = 320;
    const sampleH = 180;
    const canvas = document.createElement('canvas');
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return fallback;

    const yStart = Math.floor(sampleH * 0.48);
    const yEnd = Math.floor(sampleH * 0.96);
    const xStart = Math.floor(sampleW * 0.1);
    const xEnd = Math.floor(sampleW * 0.9);
    const rowCount = yEnd - yStart;
    const rowScores = new Float32Array(rowCount);
    let sampledFrames = 0;

    for (const frac of sampleFractions) {
      const targetTime = Math.min(dur - 0.1, s + span * frac);
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 1800);
        video.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        try {
          video.currentTime = targetTime;
        } catch {
          window.clearTimeout(timer);
          resolve();
        }
      });

      ctx.drawImage(video, 0, 0, sampleW, sampleH);
      const { data } = ctx.getImageData(0, yStart, sampleW, rowCount);

      for (let r = 0; r < rowCount; r++) {
        let edges = 0;
        let bright = 0;
        let prevLuma = 0;
        const rowOffset = r * sampleW * 4;
        for (let x = xStart; x < xEnd; x++) {
          const idx = rowOffset + x * 4;
          const luma = data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
          if (x > xStart) {
            const diff = Math.abs(luma - prevLuma);
            // Subtitle strokes produce sharp horizontal light/dark transitions
            if (diff > 48) edges += 1;
          }
          if (luma > 205) bright += 1;
          prevLuma = luma;
        }
        const widthSpan = Math.max(1, xEnd - xStart);
        const edgeRatio = edges / widthSpan;
        const brightRatio = bright / widthSpan;
        // Favor sharp glyph edges paired with bright fill typical of captions
        rowScores[r] += edgeRatio * (0.65 + Math.min(1.5, brightRatio * 4));
      }
      sampledFrames++;
    }

    if (sampledFrames === 0) return fallback;

    // Normalize + smooth with 3-row moving average
    const smoothed = new Float32Array(rowCount);
    let maxVal = 0;
    let sumVal = 0;
    for (let r = 0; r < rowCount; r++) {
      const a = rowScores[Math.max(0, r - 1)];
      const b = rowScores[r];
      const c = rowScores[Math.min(rowCount - 1, r + 1)];
      const avg = (a + b * 2 + c) / (4 * sampledFrames);
      smoothed[r] = avg;
      sumVal += avg;
      if (avg > maxVal) maxVal = avg;
    }

    const meanVal = sumVal / Math.max(1, rowCount);
    const threshold = Math.max(meanVal * 1.48, maxVal * 0.56);

    if (maxVal < 0.045 || maxVal < meanVal * 1.25) {
      return { ...fallback, sampledFrames };
    }

    // Find the strongest contiguous horizontal band
    let bestStart = 0;
    let bestEnd = 0;
    let bestBandSum = 0;
    let curStart = -1;
    let curSum = 0;

    for (let r = 0; r < rowCount; r++) {
      if (smoothed[r] >= threshold) {
        if (curStart === -1) {
          curStart = r;
          curSum = 0;
        }
        curSum += smoothed[r];
      } else if (curStart !== -1) {
        if (curSum > bestBandSum) {
          bestBandSum = curSum;
          bestStart = curStart;
          bestEnd = r - 1;
        }
        curStart = -1;
      }
    }
    if (curStart !== -1 && curSum > bestBandSum) {
      bestBandSum = curSum;
      bestStart = curStart;
      bestEnd = rowCount - 1;
    }

    const topPct = ((yStart + bestStart) / sampleH) * 100;
    const botEdgePct = ((yStart + bestEnd + 1) / sampleH) * 100;
    const rawHeight = botEdgePct - topPct;
    const padPct = 3.5;

    const heightPct = Math.round(Math.max(10, Math.min(28, rawHeight + padPct * 2)));
    const bottomPct = Math.round(Math.max(2, Math.min(35, 100 - botEdgePct - padPct)));
    const confidence = Math.round(Math.max(40, Math.min(98, (maxVal / Math.max(0.01, meanVal)) * 32)));

    return {
      found: true,
      heightPct,
      bottomPct,
      confidence,
      sampledFrames,
    };
  } catch {
    return fallback;
  } finally {
    video.src = '';
    URL.revokeObjectURL(url);
  }
}
