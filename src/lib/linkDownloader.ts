export interface LinkDownloadProgress {
  percent: number;
  message: string;
  platformLabel: string;
  speedText?: string;
  etaSec?: number | null;
}

export interface LinkDownloadResult {
  file: File;
  title: string;
  platform: string;
  platformLabel: string;
}

/**
 * Extracts the first HTTP/HTTPS URL even when pasted with messy share copy
 * (e.g. RedNote/Xiaohongshu: "85 复制打开小红书... http://xhslink.com/a/xxx").
 */
export function extractUrlFromShareText(raw: string): string {
  const trimmed = (raw || '').trim();
  const match = trimmed.match(/https?:\/\/[^\s<>"'，。；！？、（）【】]+/i);
  if (!match) return '';
  return match[0].replace(/[),.;!?]+$/, '');
}

export function detectLinkPlatformLabel(raw: string): string {
  const extracted = extractUrlFromShareText(raw);
  if (!extracted) return '';
  try {
    const host = new URL(extracted).hostname.toLowerCase();
    const matches = (domains: string[]) =>
      domains.some((d) => host === d || host.endsWith(`.${d}`));
    if (matches(['xiaohongshu.com', 'xhslink.com', 'rednote.com', 'xhscdn.com'])) return 'RedNote';
    if (matches(['facebook.com', 'fb.watch', 'fb.com'])) return 'Facebook';
    if (matches(['youtube.com', 'youtu.be'])) return 'YouTube';
    if (matches(['tiktok.com'])) return 'TikTok';
    if (matches(['instagram.com'])) return 'Instagram';
    if (matches(['bilibili.com', 'b23.tv'])) return 'Bilibili';
    if (matches(['douyin.com', 'iesdouyin.com'])) return 'Douyin';
    if (matches(['x.com', 'twitter.com'])) return 'X / Twitter';
    if (matches(['vimeo.com'])) return 'Vimeo';
    if (/\.(mp4|mov|webm|mkv|m4v|mp3|wav|m4a|ogg|aac)(\?|$)/i.test(extracted)) return 'Direct MP4';
    return 'Video Link';
  } catch {
    return '';
  }
}

export async function downloadVideoFromLink(
  rawInput: string,
  onProgress?: (meta: LinkDownloadProgress) => void,
  signal?: AbortSignal
): Promise<LinkDownloadResult> {
  const cleanUrl = extractUrlFromShareText(rawInput);
  if (!cleanUrl) {
    throw new Error('ဗီဒီယိုလင့်ခ် မတွေ့ပါ။ https:// ဖြင့်စသော RedNote / Facebook / TikTok / YouTube / MP4 လင့်ခ်ကို ထည့်ပေးပါ။');
  }

  onProgress?.({
    percent: 3,
    platformLabel: detectLinkPlatformLabel(cleanUrl),
    message: 'ဆာဗာသို့ လင့်ခ်ချိတ်ဆက်နေပါသည်...',
  });

  const startRes = await fetch('/api/link/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: cleanUrl }),
    signal,
  });
  const startJson = (await startRes.json().catch(() => ({}))) as {
    jobId?: string;
    platform?: string;
    platformLabel?: string;
    error?: string;
  };
  if (!startRes.ok || !startJson.jobId) {
    throw new Error(startJson.error || 'လင့်ခ်မှ ဗီဒီယို စတင်ဆွဲယူ၍မရပါ။');
  }

  const jobId = startJson.jobId;
  const platformLabel = startJson.platformLabel || detectLinkPlatformLabel(cleanUrl) || 'Video';
  const cancelJob = () => {
    void fetch(`/api/link/cancel/${jobId}`, { method: 'POST' }).catch(() => undefined);
  };
  if (signal) {
    signal.addEventListener('abort', cancelJob, { once: true });
  }

  try {
    let finalMeta: {
      title: string;
      fileName: string;
      mimeType: string;
      platform: string;
      platformLabel: string;
    } | null = null;

    while (true) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      await new Promise((r) => window.setTimeout(r, 600));
      const stRes = await fetch(`/api/link/status/${jobId}`, { signal });
      if (!stRes.ok) {
        throw new Error('ဒေါင်းလုဒ် အခြေအနေ စစ်ဆေး၍မရပါ။');
      }
      const st = (await stRes.json()) as {
        state: 'running' | 'done' | 'error' | 'cancelled';
        platform: string;
        platformLabel: string;
        percent: number;
        message: string;
        speedText?: string;
        etaSec?: number | null;
        title?: string;
        fileName?: string;
        mimeType?: string;
        error?: string;
      };

      if (st.state === 'error') {
        throw new Error(st.error || `${platformLabel} မှ ဗီဒီယို ဆွဲယူ၍မရပါ။`);
      }
      if (st.state === 'cancelled') {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (st.state === 'done') {
        finalMeta = {
          title: st.title || `${platformLabel} Video`,
          fileName: st.fileName || 'linked-video.mp4',
          mimeType: st.mimeType || 'video/mp4',
          platform: st.platform || startJson.platform || 'web',
          platformLabel: st.platformLabel || platformLabel,
        };
        break;
      }

      onProgress?.({
        percent: Math.min(96, st.percent || 10),
        platformLabel: st.platformLabel || platformLabel,
        speedText: st.speedText,
        etaSec: st.etaSec,
        message: st.message || `${platformLabel} ဆွဲယူနေပါသည်...`,
      });
    }

    onProgress?.({
      percent: 97,
      platformLabel: finalMeta.platformLabel,
      message: 'ဗီဒီယိုဖိုင် ဖွင့်ရန် ပြင်ဆင်နေပါသည်...',
    });

    const dlRes = await fetch(`/api/link/download/${jobId}`, { signal });
    if (!dlRes.ok) {
      throw new Error('ဆွဲယူပြီးသော ဗီဒီယိုဖိုင်ကို ရယူ၍မရပါ။');
    }
    const blob = await dlRes.blob();
    const file = new File([blob], finalMeta.fileName, {
      type: finalMeta.mimeType || blob.type || 'video/mp4',
    });
    onProgress?.({
      percent: 100,
      platformLabel: finalMeta.platformLabel,
      message: `${finalMeta.platformLabel} ဗီဒီယို အဆင်သင့် ဖြစ်ပါပြီ ✓`,
    });
    return {
      file,
      title: finalMeta.title,
      platform: finalMeta.platform,
      platformLabel: finalMeta.platformLabel,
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
