import type { SfxPresetId, VoiceTonePreset } from '../types/recap';

export interface VoiceToneMeta {
  id: VoiceTonePreset;
  label: string;
  hint: string;
}

export const VOICE_TONE_PRESETS: VoiceToneMeta[] = [
  { id: 'natural', label: 'Natural', hint: 'မူရင်း ကြည်လင်အသံ' },
  { id: 'cinema-deep', label: 'Cinema Deep', hint: 'ဇာတ်ကားပြန်ပြော နက်ရှိုင်းအသံ' },
  { id: 'warm-radio', label: 'Warm Radio', hint: 'နွေးထွေး Broadcast အသံ' },
  { id: 'crisp-studio', label: 'Crisp Studio', hint: 'TikTok/Reels ပြတ်သားအသံ' },
];

export interface SfxPresetMeta {
  id: Exclude<SfxPresetId, 'none'>;
  label: string;
  hint: string;
  durationSec: number;
}

export const SFX_PRESETS: SfxPresetMeta[] = [
  { id: 'whoosh', label: 'Whoosh', hint: 'အခန်းပြောင်း လေတိုးသံ', durationSec: 0.7 },
  { id: 'boom', label: 'Cinema Boom', hint: 'အမိုက်စား ဇာတ်လမ်းလှည့် Bass', durationSec: 1.4 },
  { id: 'heartbeat', label: 'Heartbeat', hint: 'ရင်ခုန်ဖွယ် စိတ်လှုပ်ရှားသံ', durationSec: 1.8 },
  { id: 'riser', label: 'Suspense Riser', hint: 'Cliffhanger မတိုင်ခင် တက်သံ', durationSec: 2.0 },
  { id: 'chime', label: 'Reveal Chime', hint: 'အချက်အလက် ပေါ်လာချိန် အသံ', durationSec: 1.1 },
  { id: 'glitch', label: 'Glitch Cut', hint: 'လျင်မြန်သော Cut အသံ', durationSec: 0.45 },
];

function encodeWavMono16(samples: Float32Array, sampleRate: number): Blob {
  const numBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + numBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numBytes, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Synthesizes clean, royalty-free cinema SFX entirely in the browser.
 * Returns a mono 44.1kHz WAV Blob usable for live preview, download, or FFmpeg export.
 */
export function synthesizeSfxWavBlob(id: Exclude<SfxPresetId, 'none'>): Blob {
  const sr = 44100;
  const meta = SFX_PRESETS.find((m) => m.id === id) || SFX_PRESETS[0];
  const len = Math.floor(sr * meta.durationSec);
  const data = new Float32Array(len);

  if (id === 'whoosh') {
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.sin(Math.PI * Math.pow(t, 0.8)) * 0.9;
      const cutoff = 0.04 + 0.35 * Math.sin(Math.PI * t);
      const noise = Math.random() * 2 - 1;
      lp += cutoff * (noise - lp);
      data[i] = lp * env;
    }
  } else if (id === 'boom') {
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const norm = i / len;
      const freq = 115 * Math.exp(-t * 3.1) + 32;
      phase += (2 * Math.PI * freq) / sr;
      const env = Math.min(1, t * 40) * Math.pow(1 - norm, 1.8);
      const sub = Math.sin(phase) * 0.82 + Math.sin(phase * 0.5) * 0.28;
      const transient = (Math.random() * 2 - 1) * Math.exp(-t * 38) * 0.45;
      data[i] = Math.tanh((sub + transient) * 1.4) * env;
    }
  } else if (id === 'heartbeat') {
    const beats = [0.05, 0.32, 0.92, 1.19];
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let val = 0;
      for (let b = 0; b < beats.length; b++) {
        const dt = t - beats[b];
        if (dt >= 0 && dt < 0.28) {
          const strength = b % 2 === 0 ? 0.95 : 0.65;
          const env = Math.sin(Math.min(1, dt / 0.025) * (Math.PI / 2)) * Math.exp(-dt * 18);
          const f = 58 * Math.exp(-dt * 4) + 34;
          val += Math.sin(2 * Math.PI * f * dt) * env * strength;
        }
      }
      data[i] = Math.tanh(val * 1.3) * 0.9;
    }
  } else if (id === 'riser') {
    let phase = 0;
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const norm = i / len;
      const freq = 90 + Math.pow(norm, 2.2) * 820;
      phase += (2 * Math.PI * freq) / sr;
      const env = Math.pow(norm, 1.6) * (norm > 0.96 ? (1 - norm) / 0.04 : 1);
      const noise = Math.random() * 2 - 1;
      lp += (0.02 + norm * 0.25) * (noise - lp);
      data[i] = (Math.sin(phase) * 0.35 + Math.sin(phase * 1.5) * 0.18 + lp * 0.55) * env * 0.85;
    }
  } else if (id === 'chime') {
    const notes = [587.33, 880, 1174.66]; // D5 A5 D6
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let sum = 0;
      notes.forEach((f, idx) => {
        const dt = t - idx * 0.06;
        if (dt >= 0) {
          const env = Math.min(1, dt * 80) * Math.exp(-dt * (3.2 + idx * 0.6));
          sum += Math.sin(2 * Math.PI * f * dt) * env * (0.38 - idx * 0.07);
        }
      });
      data[i] = sum;
    }
  } else {
    // glitch
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const norm = i / len;
      const step = Math.floor(t * 28);
      const toneFreq = 160 + ((step * 317) % 900);
      const gate = step % 3 === 1 ? 0.2 : 1;
      const sq = Math.sin(2 * Math.PI * toneFreq * t) > 0 ? 0.55 : -0.55;
      const n = (Math.random() * 2 - 1) * 0.35;
      data[i] = (sq + n) * gate * (1 - norm) * 0.72;
    }
  }

  return encodeWavMono16(data, sr);
}

let activePreviewAudio: HTMLAudioElement | null = null;
let activePreviewUrl = '';

export function previewSfxSound(
  id: Exclude<SfxPresetId, 'none'>,
  volumePercent = 85
): void {
  if (activePreviewAudio) {
    activePreviewAudio.pause();
    activePreviewAudio = null;
  }
  if (activePreviewUrl) {
    URL.revokeObjectURL(activePreviewUrl);
    activePreviewUrl = '';
  }
  const blob = synthesizeSfxWavBlob(id);
  const url = URL.createObjectURL(blob);
  activePreviewUrl = url;
  const audio = new Audio(url);
  audio.volume = Math.max(0.05, Math.min(1, volumePercent / 100));
  activePreviewAudio = audio;
  audio.onended = () => {
    if (activePreviewUrl === url) {
      URL.revokeObjectURL(url);
      activePreviewUrl = '';
    }
  };
  audio.play().catch(() => undefined);
}

export function triggerSfxDownload(id: Exclude<SfxPresetId, 'none'>): void {
  const blob = synthesizeSfxWavBlob(id);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mini-recap-sfx-${id}.wav`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
