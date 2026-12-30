import type { CopyrightEffectConfig } from '../types/recap';

export type CopyrightRiskLevel = 'low' | 'medium' | 'high';

export interface CopyrightRiskReport {
  level: CopyrightRiskLevel;
  score: number; // 0 (safest) .. 100 (highest risk)
  label: string;
  activeLayers: number;
  tips: string[];
}

export interface CopyrightRiskInput {
  durationSec: number;
  originalVolume: number; // 0..100
  hasDubAudio: boolean;
  hasBgm: boolean;
  hasWatermark: boolean;
  hasSubtitles: boolean;
  speed: number;
  effect: CopyrightEffectConfig;
}

/**
 * Estimates practical Content ID match risk based on transformative audio/visual layers.
 * Higher score = closer to raw unedited source footage.
 */
export function evaluateCopyrightRisk(input: CopyrightRiskInput): CopyrightRiskReport {
  const fx = input.effect;
  let risk = 55;
  let activeLayers = 0;
  const tips: string[] = [];

  // 1. Original movie audio (biggest trigger for Content ID)
  if (input.originalVolume >= 60) {
    risk += 25;
    tips.push('မူရင်းအသံ (Original Audio) ကို 0%–20% လောက် လျှော့ချထားပါ (OST/BGM က Copyright အထိအများဆုံးပါ)။');
  } else if (input.originalVolume >= 25) {
    risk += 10;
    if (!fx.autoDuckOriginal && input.hasDubAudio) {
      tips.push('Auto-Duck Original ကို ဖွင့်ထားရင် မြန်မာအသံဝင်တိုင်း မူရင်းအသံ အလိုအလျောက် နှိမ့်ပေးပါမယ်။');
    }
  } else {
    risk -= 20;
    activeLayers++;
  }

  // 2. Transformative audio layers
  if (input.hasDubAudio) {
    risk -= 14;
    activeLayers++;
  } else {
    tips.push('မြန်မာ AI Voiceover (Dubbing) ထည့်ပေးထားရင် Fair-Use တန်ဖိုး ပိုမြင့်ပြီး Risk လျော့ကျပါမယ်။');
  }
  if (input.hasBgm) {
    risk -= 4;
    activeLayers++;
  }
  if (fx.enabled && fx.audioEqShield) {
    risk -= 5;
    activeLayers++;
  }
  if (fx.enabled && Math.abs(fx.audioPitchShift || 0) >= 0.5) {
    risk -= 6;
    activeLayers++;
  } else if (input.originalVolume > 10 && !fx.audioPitchShift) {
    tips.push('မူရင်းအသံ ဖွင့်ထားမယ်ဆိုရင် Audio Pitch Shift (±2) သုံးပေးပါ။');
  }
  if (fx.enabled && fx.autoDuckOriginal && input.hasDubAudio && input.originalVolume > 0) {
    risk -= 6;
    activeLayers++;
  }
  if (fx.enabled && fx.ambientLayer) {
    risk -= 5;
    activeLayers++;
  }
  if (fx.enabled && fx.microDrift) {
    risk -= 6;
    activeLayers++;
  }

  // 3. Transformative visual layers
  if (fx.enabled) {
    if (fx.mirror) {
      risk -= 7;
      activeLayers++;
    }
    if ((fx.zoomPercent || 100) >= 104) {
      risk -= 5;
      activeLayers++;
    }
    if (
      Math.abs((fx.contrast ?? 100) - 100) >= 4 ||
      Math.abs((fx.saturate ?? 100) - 100) >= 5 ||
      Math.abs(fx.hueRotate || 0) >= 2
    ) {
      risk -= 5;
      activeLayers++;
    }
    if ((fx.filmGrain || 0) >= 2) {
      risk -= 5;
      activeLayers++;
    }
    if (fx.dynamicZoom) {
      risk -= 6;
      activeLayers++;
    }
    if (Math.abs(fx.microTiltDeg || 0) >= 0.5) {
      risk -= 4;
      activeLayers++;
    }
    if (fx.cinemaBorder || fx.vignette) {
      risk -= 3;
      activeLayers++;
    }
    if (fx.stripMetadata !== false) {
      risk -= 4;
      activeLayers++;
    }
  } else {
    tips.push('Copyright Shield ကို ဖွင့်ပြီး Mirror / Zoom / Film Grain / Strip Metadata သုံးပေးပါ။');
  }

  if (input.hasSubtitles) {
    risk -= 4;
    activeLayers++;
  }
  if (input.hasWatermark) {
    risk -= 3;
    activeLayers++;
  }
  if (Math.abs((input.speed || 1) - 1) >= 0.03) {
    risk -= 5;
    activeLayers++;
  }

  // 4. Long continuous runtime note
  if (input.durationSec > 180 && !fx.dynamicZoom) {
    risk += 8;
    tips.push('ဗီဒီယို ၃ မိနစ်ကျော်အတွက် Dynamic Zoom ဖွင့်ထားခြင်း (သို့) ၅–၈ စက္ကန့်အလိုက် ဖြတ်ပြခြင်းက ပိုဘေးကင်းပါတယ်။');
  }

  const score = Math.max(5, Math.min(98, Math.round(risk)));
  const level: CopyrightRiskLevel =
    score <= 35 ? 'low' : score <= 62 ? 'medium' : 'high';
  const label =
    level === 'low'
      ? 'ဘေးကင်းအဆင့် (Low Risk)'
      : level === 'medium'
        ? 'သတိထားရန် (Medium Risk)'
        : 'အန္တရာယ်များ (High Risk)';

  return {
    level,
    score,
    label,
    activeLayers,
    tips: tips.slice(0, 3),
  };
}
