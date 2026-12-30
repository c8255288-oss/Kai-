import type {
  AspectPreset,
  FitMode,
  SafeZonePlatform,
  SfxPresetId,
  SubCoverStyle,
  SubtitleStyleConfig,
  VoiceTonePreset,
  WatermarkConfig,
} from '../types/recap';

export interface ChannelPresetTemplate {
  id: string;
  name: string;
  tagline: string;
  isBuiltIn?: boolean;
  createdAt: number;
  subtitleStyle: SubtitleStyleConfig;
  watermark: WatermarkConfig;
  canvasAspect: AspectPreset;
  canvasFit: FitMode;
  safeZone: SafeZonePlatform;
  maskEnabled: boolean;
  maskCoverStyle: SubCoverStyle;
  maskHeightPct: number;
  maskBottomPct: number;
  maskCoverOpacity: number;
  voiceTone: VoiceTonePreset;
  sfxPreset: SfxPresetId;
  originalVolume: number;
  dubVolume: number;
  audioOffsetMs: number;
  autoFitDub: boolean;
  copyrightProtect: boolean;
}

const STORAGE_KEY = 'mini_recap_channel_presets_v1';
const MAX_CUSTOM_PRESETS = 20;

export const BUILT_IN_CHANNEL_PRESETS: ChannelPresetTemplate[] = [
  {
    id: 'builtin-cinema-gold',
    name: 'Cinema Gold',
    tagline: 'ရွှေရောင် Karaoke · နက်ရှိုင်းအသံ',
    isBuiltIn: true,
    createdAt: 0,
    subtitleStyle: {
      textColor: '#FFFFFF',
      outlineColor: '#000000',
      outlineWidth: 2.5,
      bgMode: 'semi',
      fontSize: 21,
      bold: true,
      visible: true,
      position: 'bottom',
      fontFamily: 'cinema',
      karaoke: true,
      karaokeColor: '#F4CA6E',
      karaokePop: true,
      customYPercent: 78,
      maxWordsPerCue: 7,
      widthPercent: 94,
    },
    watermark: {
      enabled: true,
      text: 'Mini Recap',
      position: 'top-right',
      opacity: 80,
      motionMode: 'static',
      circular: true,
    },
    canvasAspect: '9:16',
    canvasFit: 'fit',
    safeZone: 'off',
    maskEnabled: false,
    maskCoverStyle: 'feather',
    maskHeightPct: 14,
    maskBottomPct: 10,
    maskCoverOpacity: 72,
    voiceTone: 'cinema-deep',
    sfxPreset: 'whoosh',
    originalVolume: 12,
    dubVolume: 100,
    audioOffsetMs: 0,
    autoFitDub: true,
    copyrightProtect: true,
  },
  {
    id: 'builtin-tiktok-viral',
    name: 'TikTok Viral',
    tagline: '9:16 · Pop-in အဝါရောင် · Safe-Zone',
    isBuiltIn: true,
    createdAt: 0,
    subtitleStyle: {
      textColor: '#FFFFFF',
      outlineColor: '#000000',
      outlineWidth: 3,
      bgMode: 'none',
      fontSize: 24,
      bold: true,
      visible: true,
      position: 'custom',
      fontFamily: 'rounded',
      karaoke: true,
      karaokeColor: '#FFEA00',
      karaokePop: true,
      customYPercent: 68,
      maxWordsPerCue: 5,
      widthPercent: 90,
    },
    watermark: {
      enabled: true,
      text: 'Recap Channel',
      position: 'top-left',
      opacity: 75,
      motionMode: 'static',
      circular: true,
    },
    canvasAspect: '9:16',
    canvasFit: 'fill',
    safeZone: 'tiktok',
    maskEnabled: true,
    maskCoverStyle: 'feather',
    maskHeightPct: 15,
    maskBottomPct: 14,
    maskCoverOpacity: 78,
    voiceTone: 'crisp-studio',
    sfxPreset: 'boom',
    originalVolume: 8,
    dubVolume: 105,
    audioOffsetMs: 0,
    autoFitDub: true,
    copyrightProtect: true,
  },
  {
    id: 'builtin-clean-news',
    name: 'Clean News',
    tagline: 'ရှင်းလင်းစာတန်း · 16:9 / Original',
    isBuiltIn: true,
    createdAt: 0,
    subtitleStyle: {
      textColor: '#F4F6FA',
      outlineColor: '#000000',
      outlineWidth: 1.5,
      bgMode: 'solid',
      fontSize: 19,
      bold: true,
      visible: true,
      position: 'bottom',
      fontFamily: 'classic',
      karaoke: false,
      karaokeColor: '#22D3EE',
      karaokePop: false,
      customYPercent: 82,
      maxWordsPerCue: 9,
      widthPercent: 96,
    },
    watermark: {
      enabled: true,
      text: 'Daily Recap',
      position: 'top-right',
      opacity: 85,
      motionMode: 'static',
      circular: true,
    },
    canvasAspect: 'original',
    canvasFit: 'fit',
    safeZone: 'off',
    maskEnabled: false,
    maskCoverStyle: 'dark-bar',
    maskHeightPct: 13,
    maskBottomPct: 6,
    maskCoverOpacity: 82,
    voiceTone: 'warm-radio',
    sfxPreset: 'none',
    originalVolume: 15,
    dubVolume: 100,
    audioOffsetMs: 0,
    autoFitDub: true,
    copyrightProtect: false,
  },
];

export function loadCustomChannelPresets(): ChannelPresetTemplate[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ChannelPresetTemplate =>
          Boolean(item) && typeof item.id === 'string' && typeof item.name === 'string' && Boolean(item.subtitleStyle)
      )
      .slice(0, MAX_CUSTOM_PRESETS);
  } catch {
    return [];
  }
}

export function loadAllChannelPresets(): ChannelPresetTemplate[] {
  return [...BUILT_IN_CHANNEL_PRESETS, ...loadCustomChannelPresets()];
}

export function saveCustomChannelPreset(
  preset: Omit<ChannelPresetTemplate, 'id' | 'createdAt' | 'isBuiltIn'>
): ChannelPresetTemplate[] {
  const cleanName = preset.name.trim().slice(0, 32) || 'My Channel';
  const existing = loadCustomChannelPresets();
  const nextItem: ChannelPresetTemplate = {
    ...preset,
    name: cleanName,
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    isBuiltIn: false,
    createdAt: Date.now(),
  };
  const updated = [nextItem, ...existing].slice(0, MAX_CUSTOM_PRESETS);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage quota errors gracefully
  }
  return [...BUILT_IN_CHANNEL_PRESETS, ...updated];
}

export function deleteCustomChannelPreset(id: string): ChannelPresetTemplate[] {
  const existing = loadCustomChannelPresets().filter((p) => p.id !== id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // ignore
  }
  return [...BUILT_IN_CHANNEL_PRESETS, ...existing];
}
