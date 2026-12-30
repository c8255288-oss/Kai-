export interface TimedAudioClip {
  startSec: number;
  endSec?: number;
  audioUrl: string;
}

function encodeWavPcm16(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * Offline-mixes multiple per-line AI voice clips into a single aligned WAV track
 * so multi-speaker / line-by-line parts can export directly through Turbo FFmpeg.
 */
export async function mixLineAudiosToWavBlob(
  clips: TimedAudioClip[],
  totalDurationSec: number,
  signal?: AbortSignal
): Promise<Blob | null> {
  if (!clips.length) return null;
  const sampleRate = 24000; // compact & crisp for speech (prevents huge WAV uploads)
  const decodedItems: Array<{ startSec: number; audio: AudioBuffer }> = [];

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const tempCtx = new AudioCtx();
  let maxEndSec = Math.max(1, totalDurationSec);

  try {
    for (const clip of clips) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (!clip.audioUrl) continue;
      const res = await fetch(clip.audioUrl, { signal });
      if (!res.ok) continue;
      const arr = await res.arrayBuffer();
      const buf = await tempCtx.decodeAudioData(arr.slice(0));
      const startSec = Math.max(0, clip.startSec || 0);
      decodedItems.push({ startSec, audio: buf });
      maxEndSec = Math.max(maxEndSec, startSec + buf.duration);
    }
  } finally {
    await tempCtx.close().catch(() => undefined);
  }

  if (decodedItems.length === 0) return null;

  // Keep clips strictly ordered by timestamp so anti-overlap slot detection is accurate
  decodedItems.sort((a, b) => a.startSec - b.startSec);

  // Cap WAV buffer at 25 minutes safely to stay well within mobile RAM
  const cappedDuration = Math.min(25 * 60, maxEndSec + 0.35);
  const frameCount = Math.max(1, Math.ceil(cappedDuration * sampleRate));
  const offline = new OfflineAudioContext(1, frameCount, sampleRate);

  for (let i = 0; i < decodedItems.length; i++) {
    const item = decodedItems[i];
    if (item.startSec >= cappedDuration) continue;
    const nextStart = i + 1 < decodedItems.length ? decodedItems[i + 1].startSec : cappedDuration;
    const slotSec = Math.max(0.25, nextStart - item.startSec - 0.04);
    const rawDur = item.audio.duration;

    // Gentle speed fit (capped at 1.28x) if a TTS sentence runs slightly past the next line's cue
    const rate = rawDur > slotSec + 0.06 ? Math.min(1.28, rawDur / slotSec) : 1;
    const effectiveDur = rawDur / rate;

    const src = offline.createBufferSource();
    src.buffer = item.audio;
    src.playbackRate.value = rate;

    const gain = offline.createGain();
    const fadeStart = item.startSec + Math.max(0.05, Math.min(effectiveDur, slotSec) - 0.018);
    const fadeEnd = item.startSec + Math.min(effectiveDur, slotSec);
    gain.gain.setValueAtTime(1, item.startSec);
    if (rawDur / rate > slotSec) {
      gain.gain.setValueAtTime(1, fadeStart);
      gain.gain.linearRampToValueAtTime(0, fadeEnd);
    }

    src.connect(gain);
    gain.connect(offline.destination);
    src.start(item.startSec);
    if (rawDur / rate > slotSec) {
      src.stop(fadeEnd + 0.01);
    }
  }

  const rendered = await offline.startRendering();
  return encodeWavPcm16(rendered);
}
