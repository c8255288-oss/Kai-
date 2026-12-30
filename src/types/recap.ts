export type TranscriptionEngine = 'gemini' | 'assemblyai';
export type EngineUsed = 'gemini' | 'assemblyai' | 'manual';

export interface SrtCue {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
  originalText?: string;
}

export type RecapStylePreset =
  | 'conversational'
  | 'tiktok_hook'
  | 'dramatic'
  | 'comedy'
  | 'news';

export const RECAP_STYLE_OPTIONS: Array<{
  id: RecapStylePreset;
  label: string;
  hint: string;
}> = [
  { id: 'conversational', label: 'စကားပြောဟန်', hint: 'ရင်းနှီးပြီး သဘာဝကျတဲ့ ပုံပြင်ပြောဟန်' },
  { id: 'tiktok_hook', label: 'TikTok Hook', hint: 'အစကတည်းက ဆွဲဆောင်ပြီး တိုတိုတုတ်တုတ်' },
  { id: 'dramatic', label: 'ဒရာမာ / Thriller', hint: 'စိတ်လှုပ်ရှားဖွယ် ရုပ်ရှင် Recap ဟန်' },
  { id: 'comedy', label: 'ဟာသဟန်', hint: 'ပေါ့ပေါ့ပါးပါး ရယ်စရာကောင်းတဲ့ အပြော' },
  { id: 'news', label: 'သတင်းဟန်', hint: 'ရှင်းလင်းပြတ်သားတဲ့ သတင်းတင်ဆက်ဟန်' },
];

export type WatermarkPosition =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export type WatermarkMotionMode = 'static' | 'bounce-corners' | 'wander';

export interface WatermarkConfig {
  enabled: boolean;
  text: string;
  position: WatermarkPosition;
  opacity: number; // 20..100
  motionMode?: WatermarkMotionMode;
  circular?: boolean;
}

export const DEFAULT_WATERMARK_CONFIG: WatermarkConfig = {
  enabled: false,
  text: 'Mini Recap',
  position: 'top-right',
  opacity: 80,
  motionMode: 'static',
  circular: true,
};

export type SubCoverStyle = 'blur' | 'feather' | 'gradient-bar' | 'dark-bar';

export interface BlurRegionConfig {
  enabled: boolean;
  x: number; // normalized 0..100 (%)
  y: number; // normalized 0..100 (%)
  width: number; // normalized 5..100 (%)
  height: number; // normalized 4..60 (%)
  intensity: number; // blur px 4..30
  coverStyle?: SubCoverStyle;
  coverOpacity?: number; // 30..95 (%)
}

export const DEFAULT_BLUR_REGION: BlurRegionConfig = {
  enabled: false,
  x: 10,
  y: 78,
  width: 80,
  height: 14,
  intensity: 14,
  coverStyle: 'feather',
  coverOpacity: 72,
};

export type VoiceTonePreset = 'natural' | 'cinema-deep' | 'warm-radio' | 'crisp-studio';
export type SfxPresetId = 'none' | 'whoosh' | 'boom' | 'heartbeat' | 'riser' | 'chime' | 'glitch';
export type SafeZonePlatform = 'off' | 'tiktok' | 'reels' | 'shorts';

export interface CopyrightEffectConfig {
  enabled: boolean;
  zoomPercent: number; // 100..120
  mirror: boolean;
  contrast: number; // 80..135 (%)
  saturate: number; // 70..145 (%)
  brightness: number; // 85..120 (%)
  hueRotate: number; // -20..20 (deg)
  vignette: boolean;
  freezeJitter: boolean;
  // Advanced transformative / fingerprint shield options
  audioPitchShift?: number; // -6..6 semitones on original audio
  audioEqShield?: boolean; // 80Hz highpass + mid dip + treble lift
  autoDuckOriginal?: boolean; // sidechain duck original audio under Burmese dub
  ambientLayer?: boolean; // subtle cinema room-tone pink-noise bed
  ambientLevel?: number; // 1..10 subtle volume level
  microDrift?: boolean; // continuous zero-drift phase/stereo/tremolo wave
  filmGrain?: number; // 0..12 subtle organic grain
  microTiltDeg?: number; // -2.5..2.5 deg slight angle + overscan
  cinemaBorder?: boolean; // dark frame border
  dynamicZoom?: boolean; // smooth rhythmic Ken Burns zoom pulse
  stripMetadata?: boolean; // FFmpeg -map_metadata -1 -map_chapters -1
}

export const DEFAULT_COPYRIGHT_EFFECT: CopyrightEffectConfig = {
  enabled: false,
  zoomPercent: 106,
  mirror: false,
  contrast: 106,
  saturate: 108,
  brightness: 102,
  hueRotate: 2,
  vignette: true,
  freezeJitter: false,
  audioPitchShift: 0,
  audioEqShield: true,
  autoDuckOriginal: true,
  ambientLayer: false,
  ambientLevel: 3,
  microDrift: false,
  filmGrain: 4,
  microTiltDeg: 0,
  cinemaBorder: false,
  dynamicZoom: false,
  stripMetadata: true,
};

export interface EditorClipSegment {
  id: string;
  startSec: number; // relative to part start (0..partSpan)
  endSec: number;
  deleted?: boolean;
}

export type ExportResolution = '720p' | '1080p' | '2k' | '4k';

export interface VoiceLineItem {
  id: string;
  index: number;
  startSec: number;
  endSec: number;
  text: string;
  audioUrl?: string;
  audioMime?: string;
  source?: 'tts' | 'mic';
  voiceId?: string;
}

export interface BgmConfig {
  enabled: boolean;
  useBuiltIn: boolean;
  volume: number; // 0..100
  autoDuck: boolean;
}

export const DEFAULT_BGM_CONFIG: BgmConfig = {
  enabled: false,
  useBuiltIn: true,
  volume: 22,
  autoDuck: true,
};

export interface RecapResult {
  title: string;
  paragraphs: string[];
  transcript: string;
  detectedLanguage: string;
  durationSec: number;
  srtCues: SrtCue[];
  srtContent: string;
  sourceLabel: string;
  engineUsed?: EngineUsed;
}

export interface RecapHistoryItem {
  id: string;
  createdAt: number;
  result: RecapResult;
}

export interface ServerCapabilities {
  geminiReady: boolean;
  assemblyAiReady: boolean;
  ffmpegReady?: boolean;
  ytDlpReady?: boolean;
}

export type TargetLanguage = 'my' | 'en' | 'th' | 'zh';

export interface VideoPart {
  id: string;
  index: number;
  label: string;
  startSec: number;
  endSec: number;
  kind: 'split' | 'peak';
  peakScore?: number;
  transcript?: string;
  pastedScript?: string;
  title?: string;
  srtCues?: SrtCue[];
  recapToRecapReady?: boolean;
  targetLang?: TargetLanguage;
  copyrightProtect?: boolean;
  dubAudioUrl?: string;
  dubAudioMime?: string;
  dubVoiceName?: string;
  voiceLines?: VoiceLineItem[];
  clipSegments?: EditorClipSegment[];
  blurRegion?: BlurRegionConfig;
  copyrightEffect?: CopyrightEffectConfig;
}

export interface SavedLongVideoProject {
  id: string;
  title: string;
  fileName: string;
  sourceUrl?: string;
  durationSec: number;
  chunkMinutes: number | null;
  partsCount: number;
  completedCount: number;
  updatedAt: number;
}

export type AspectPreset = 'original' | '9:16' | '3:4' | '16:9' | '1:1';
export type FitMode = 'fill' | 'fit';

export interface CanvasSettings {
  aspect: AspectPreset;
  fit: FitMode;
  scalePercent: number;
  background: string;
  mirror: boolean;
  splitLayout?: 'none' | 'dual-top-bottom';
  splitTitle?: string;
  splitRatio?: number; // 40..70 (% height for top movie scene)
}

export const DEFAULT_CANVAS_SETTINGS: CanvasSettings = {
  aspect: 'original',
  fit: 'fill',
  scalePercent: 100,
  background: 'blur',
  mirror: false,
  splitLayout: 'none',
  splitTitle: '',
  splitRatio: 54,
};

export type SubtitleBgMode = 'none' | 'semi' | 'solid' | 'gold';
export type SubtitlePosition = 'bottom' | 'middle' | 'top' | 'custom';
export type SubtitleFontStyle = 'classic' | 'rounded' | 'cinema';

export interface SubtitleStyleConfig {
  textColor: string;
  outlineColor: string;
  outlineWidth: number;
  bgMode: SubtitleBgMode;
  fontSize: number;
  bold: boolean;
  visible?: boolean;
  position?: SubtitlePosition;
  fontFamily?: SubtitleFontStyle;
  karaoke?: boolean;
  karaokeColor?: string;
  karaokePop?: boolean;
  customYPercent?: number; // 10..95 from top
  maxWordsPerCue?: number; // 3..14 words
  widthPercent?: number; // 50..100
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyleConfig = {
  textColor: '#F5C542',
  outlineColor: '#000000',
  outlineWidth: 2,
  bgMode: 'semi',
  fontSize: 20,
  bold: true,
  visible: true,
  position: 'bottom',
  fontFamily: 'classic',
  karaoke: false,
  karaokeColor: '#FFEA00',
  karaokePop: true,
  customYPercent: 72,
  maxWordsPerCue: 7,
  widthPercent: 96,
};

export type ProgressStage =
  | 'preparing'
  | 'downloading'
  | 'transcribing'
  | 'writing'
  | 'subtitles'
  | 'done';

export interface RecapStreamEventProgress {
  type: 'progress';
  stage: ProgressStage;
  percent: number;
  message: string;
}

export interface RecapStreamEventResult {
  type: 'result';
  data: RecapResult;
}

export interface RecapStreamEventError {
  type: 'error';
  code: string;
  message: string;
}

export type RecapStreamEvent =
  | RecapStreamEventProgress
  | RecapStreamEventResult
  | RecapStreamEventError;
