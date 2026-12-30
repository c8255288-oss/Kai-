import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  BookmarkPlus,
  Check,
  Copy,
  Cpu,
  Crop,
  Download,
  ExternalLink,
  Film,
  FlipHorizontal2,
  GripHorizontal,
  Hash,
  History,
  Image as ImageIcon,
  Link2,
  Loader2,
  Maximize2,
  Mic,
  Minus,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { prepareMediaPayload, readMediaDuration, MAX_VIDEO_DURATION_SEC } from '../lib/audio';
import { mixLineAudiosToWavBlob } from '../lib/audioMix';
import { detectSubtitleBlurBand } from '../lib/autoBlurDetect';
import { exportBurnedVideo, getExportEstimate } from '../lib/exportVideo';
import { exportWithTurboFfmpeg } from '../lib/fastExport';
import { exportWithWebCodecsHardware, isWebCodecsSupported } from '../lib/hardwareExport';
import {
  deleteCustomChannelPreset,
  loadAllChannelPresets,
  saveCustomChannelPreset,
} from '../lib/channelPresets';
import type { ChannelPresetTemplate } from '../lib/channelPresets';
import {
  clearJobHistory,
  deleteJobHistoryItem,
  formatHistoryDate,
  loadJobHistory,
  saveJobHistoryItem,
} from '../lib/jobHistory';
import type { JobHistoryItem } from '../lib/jobHistory';
import {
  detectLinkPlatformLabel,
  downloadVideoFromLink,
} from '../lib/linkDownloader';
import type { LinkDownloadProgress } from '../lib/linkDownloader';
import { CopyrightShieldPanel } from './CopyrightShieldPanel';
import { SafeZoneOverlay, SafeZoneSelector } from './SafeZoneOverlay';
import {
  SFX_PRESETS,
  VOICE_TONE_PRESETS,
  previewSfxSound,
  triggerSfxDownload,
} from '../lib/sfxPack';
import {
  buildCuesFromParts,
  buildSrtContent,
  formatDisplayDuration,
  rechunkCuesByWords,
  splitBurmeseKaraokeTokens,
  subtitleBgClass,
  subtitleTextShadow,
  triggerAssDownload,
  triggerSrtDownload,
} from '../lib/srt';
import {
  captureVideoFrameDataUrl,
  renderPlatformThumbnail,
  THUMBNAIL_SPECS,
  triggerDataUrlDownload,
} from '../lib/thumbnail';
import type { ThumbnailRatio } from '../lib/thumbnail';
import {
  DEFAULT_BLUR_REGION,
  DEFAULT_COPYRIGHT_EFFECT,
} from '../types/recap';
import type {
  AspectPreset,
  BgmConfig,
  BlurRegionConfig,
  CanvasSettings,
  CopyrightEffectConfig,
  ExportResolution,
  RecapResult,
  RecapStylePreset,
  SafeZonePlatform,
  ServerCapabilities,
  SfxPresetId,
  SrtCue,
  SubCoverStyle,
  SubtitleStyleConfig,
  TargetLanguage,
  TranscriptionEngine,
  VoiceTonePreset,
  WatermarkConfig,
  WatermarkMotionMode,
} from '../types/recap';

type StudioTab = 'video' | 'audio' | 'subtitle' | 'extra' | 'gemini';
type StudioPhase = 'configure' | 'manual-gemini' | 'processing' | 'result';
type StudioMode = 'recap' | 'subtitle';

interface TranscriptLine {
  id: number;
  timeLabel: string;
  startSec: number;
  endSec: number;
  text: string;
}

interface ParsedManualPaste {
  lines: string[];
  title?: string;
  caption?: string;
  hashtags?: string[];
  matchedCount: number;
  isValid: boolean;
}

interface RecapStudioDrawerProps {
  open: boolean;
  onClose: () => void;
  initialFile: File | null;
  initialTitle?: string;
  initialStartSec?: number;
  initialEndSec?: number;
  onFileSelect: (file: File) => void;
  engine: TranscriptionEngine;
  onEngineChange: (engine: TranscriptionEngine) => void;
  capabilities: ServerCapabilities;
  canvas: CanvasSettings;
  onCanvasChange: (next: CanvasSettings) => void;
  subtitleStyle: SubtitleStyleConfig;
  onSubtitleStyleChange: (next: SubtitleStyleConfig) => void;
  watermark: WatermarkConfig;
  onWatermarkChange: (next: WatermarkConfig) => void;
  watermarkLogoUrl: string | null;
  onWatermarkLogoSelect: (file: File | null) => void;
  bgm: BgmConfig;
  onBgmChange: (next: BgmConfig) => void;
  bgmFile: File | null;
  onBgmFileSelect: (file: File | null) => void;
  stylePreset: RecapStylePreset;
  characterNotes: string;
  onApplyRecapResult: (recap: RecapResult) => void;
  onOpenManualEditor?: () => void;
}

const STUDIO_STEPS = [
  'အသံကို ပြင်ဆင်နေသည်...',
  'စာသားထုတ်ခြင်း',
  'ဘာသာပြန် / ဇာတ်ညွှန်းရေးခြင်း',
  'အသံသွင်းခြင်း',
  'Thumbnail / Caption ဖန်တီးခြင်း',
  'ဗီဒီယို အချောသတ်ထုတ်ယူခြင်း',
];

const ASPECT_OPTIONS: Array<{ id: AspectPreset; label: string }> = [
  { id: 'original', label: 'မူရင်း' },
  { id: '9:16', label: '9:16' },
  { id: '3:4', label: '3:4' },
  { id: '16:9', label: '16:9' },
  { id: '1:1', label: '1:1' },
];

const OUTPUT_LANG_OPTIONS: Array<{ id: TargetLanguage; label: string }> = [
  { id: 'my', label: 'မြန်မာ' },
  { id: 'en', label: 'English' },
  { id: 'th', label: 'ไทย' },
];

const SOURCE_LANG_OPTIONS = [
  { id: 'auto', label: 'အလိုအလျောက်' },
  { id: 'en', label: 'English (en)' },
  { id: 'zh', label: '中文 (zh)' },
  { id: 'th', label: 'ไทย (th)' },
  { id: 'ko', label: '한국어 (ko)' },
  { id: 'ja', label: '日本語 (ja)' },
  { id: 'my', label: 'မြန်မာ (my)' },
];

const VOICE_OPTIONS = [
  { id: 'my-MM-ThihaNeural', label: 'သီဟ (အမျိုးသား)', hint: 'ကြည်လင်ပြတ်သား Edge TTS' },
  { id: 'my-MM-NilarNeural', label: 'နီလာ (အမျိုးသမီး)', hint: 'နူးညံ့သဘာဝကျ Edge TTS' },
  { id: 'dual-mm', label: 'သီဟ + နီလာ (အလှည့်ကျ)', hint: 'စာပိုဒ်တစ်လှည့်စီ အသံထွက်' },
  { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew (EN)', hint: 'Natural English narration' },
  { id: 'th-TH-NiwatNeural', label: 'Niwat (TH)', hint: 'Thai Edge TTS voice' },
  { id: 'zh-CN-YunxiNeural', label: 'Yunxi (ZH)', hint: 'Chinese Edge TTS voice' },
];

const SUB_TEXT_SWATCHES = ['#FFFFFF', '#F5C542', '#FFEA00', '#67E8F9', '#F87171', '#86EFAC', '#F9A8D4'];
const SUB_OUTLINE_SWATCHES = ['#000000', '#1F2937', '#FFFFFF', '#7F1D1D', '#1E3A8A', 'none'];

function formatShortTime(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${mins}:${rem.toFixed(1).padStart(4, '0')}`;
}

function parseTranscriptToLines(raw: string, fallbackDurationSec: number): TranscriptLine[] {
  const lines = raw
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const parsed: TranscriptLine[] = [];
  const timeRegex = /^\[?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\]?\s*[-|:]?\s*(.*)$/;

  lines.forEach((line, idx) => {
    const clean = line.replace(/^\d+\s*[|.)]\s*/, '');
    const m = clean.match(timeRegex);
    if (m && m[4]) {
      const mm = Number(m[1]);
      const ss = Number(m[2]);
      const ms = m[3] ? Number(m[3].padEnd(3, '0')) / 1000 : 0;
      const startSec = mm * 60 + ss + ms;
      parsed.push({
        id: idx + 1,
        timeLabel: formatShortTime(startSec),
        startSec,
        endSec: startSec + 4,
        text: m[4].trim(),
      });
    } else {
      const estDur = Math.max(lines.length * 4, fallbackDurationSec || lines.length * 4);
      const step = estDur / lines.length;
      const startSec = idx * step;
      parsed.push({
        id: idx + 1,
        timeLabel: formatShortTime(startSec),
        startSec: Number(startSec.toFixed(1)),
        endSec: Number(Math.max(startSec + 1.5, (idx + 1) * step).toFixed(1)),
        text: clean,
      });
    }
  });

  // Refine endSec using next line startSec
  for (let i = 0; i < parsed.length; i++) {
    if (i < parsed.length - 1 && parsed[i + 1].startSec > parsed[i].startSec) {
      parsed[i].endSec = Number(parsed[i + 1].startSec.toFixed(1));
    } else if (fallbackDurationSec > parsed[i].startSec) {
      parsed[i].endSec = Number(fallbackDurationSec.toFixed(1));
    }
  }
  return parsed;
}

function parseManualGeminiPaste(raw: string, expectedCount: number): ParsedManualPaste {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { lines: [], matchedCount: 0, isValid: false };
  }

  // Strip optional markdown code fences
  const unwrapped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (unwrapped.startsWith('{') || unwrapped.startsWith('[')) {
    try {
      const data = JSON.parse(unwrapped) as
        | {
            lines?: Array<string | { id?: number; text?: string }>;
            title?: string;
            caption?: string;
            hashtags?: string[];
          }
        | Array<string | { id?: number; text?: string }>;

      const rawLines = Array.isArray(data) ? data : Array.isArray(data.lines) ? data.lines : [];
      const extracted = rawLines
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (item && typeof item.text === 'string') return item.text.trim();
          return '';
        })
        .filter(Boolean);

      const title = !Array.isArray(data) && typeof data.title === 'string' ? data.title.trim() : undefined;
      const caption = !Array.isArray(data) && typeof data.caption === 'string' ? data.caption.trim() : undefined;
      const hashtags =
        !Array.isArray(data) && Array.isArray(data.hashtags)
          ? data.hashtags
              .map((h) => String(h).trim())
              .filter(Boolean)
              .map((h) => (h.startsWith('#') ? h : `#${h}`))
          : undefined;

      if (extracted.length > 0) {
        return {
          lines: extracted,
          title,
          caption,
          hashtags,
          matchedCount: extracted.length,
          isValid: expectedCount > 0 ? extracted.length === expectedCount : true,
        };
      }
    } catch {
      // Fallback to plain line parser below
    }
  }

  const plainLines = trimmed
    .split(/\r?\n+/)
    .map((l) => l.replace(/^\d+\s*[|.:)]\s*/, '').trim())
    .filter(Boolean);

  return {
    lines: plainLines,
    matchedCount: plainLines.length,
    isValid: expectedCount > 0 ? plainLines.length === expectedCount : plainLines.length > 0,
  };
}

function buildGeminiManualPrompt(
  lines: TranscriptLine[],
  targetLang: TargetLanguage,
  includeSocial: boolean,
  hashtagKeyword: string,
  includeFyp: boolean,
  characterNotes: string
): string {
  const langName =
    targetLang === 'en' ? 'natural English' : targetLang === 'th' ? 'natural Thai' : 'natural spoken Myanmar Unicode (မြန်မာဘာသာ၊ Zawgyi မသုံးရ)';
  const formatted = lines.map((l) => `${l.id} | ${l.timeLabel} | ${l.text}`).join('\n');
  const linesCount = lines.length;

  return [
    `You are translating and polishing a video recap script into ${langName}.`,
    `Please translate ALL ${linesCount} numbered lines accurately while preserving the EXACT line count (${linesCount} lines).`,
    characterNotes.trim() ? `Glossary / character names to keep consistent: ${characterNotes.trim()}` : '',
    includeSocial
      ? `Also write a short catchy thumbnail title (3-6 Burmese words), a 2-3 line social caption, and 8-10 hashtags${hashtagKeyword.trim() ? ` focusing on "${hashtagKeyword.trim()}"` : ''}${includeFyp ? ' including #fyp' : ''}.`
      : '',
    'Return ONLY valid JSON matching this format:',
    includeSocial
      ? `{"lines":[{"id":1,"text":"..."}],"title":"...","caption":"...","hashtags":["#..."]}`
      : `{"lines":[{"id":1,"text":"..."}]}`,
    '',
    'Source Transcript:',
    formatted,
  ]
    .filter(Boolean)
    .join('\n');
}

export function RecapStudioDrawer({
  open,
  onClose,
  initialFile,
  initialTitle,
  initialStartSec,
  initialEndSec,
  onFileSelect,
  engine,
  onEngineChange,
  capabilities,
  canvas,
  onCanvasChange,
  subtitleStyle,
  onSubtitleStyleChange,
  watermark,
  onWatermarkChange,
  watermarkLogoUrl,
  onWatermarkLogoSelect,
  bgm,
  onBgmChange,
  bgmFile,
  onBgmFileSelect,
  stylePreset,
  characterNotes,
  onApplyRecapResult,
  onOpenManualEditor,
}: RecapStudioDrawerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const exportedUrlRef = useRef<string>('');
  const dubUrlRef = useRef<string>('');

  const [phase, setPhase] = useState<StudioPhase>('configure');
  const [activeTab, setActiveTab] = useState<StudioTab>('video');

  // Local media state (uses initialFile or user-uploaded/downloaded file inside studio)
  const [file, setFile] = useState<File | null>(initialFile);
  const [durationSec, setDurationSec] = useState<number>(0);
  const [rangeStartSec, setRangeStartSec] = useState<number>(0);
  const [rangeEndSec, setRangeEndSec] = useState<number>(0);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [linkInput, setLinkInput] = useState<string>('');
  const [linkBusy, setLinkBusy] = useState<boolean>(false);
  const [linkProgress, setLinkProgress] = useState<LinkDownloadProgress | null>(null);
  const linkAbortRef = useRef<AbortController | null>(null);
  const [studioNotice, setStudioNotice] = useState<string>('');
  const [studioError, setStudioError] = useState<string>('');

  // Configure options matching all 14 screenshots
  const [studioMode, setStudioMode] = useState<StudioMode>('recap');
  const [exportResolution, setExportResolution] = useState<ExportResolution>('1080p');
  const [outputLang, setOutputLang] = useState<TargetLanguage>('my');
  const [sourceLang, setSourceLang] = useState<string>('auto');

  // Audio tab
  const [voiceId, setVoiceId] = useState<string>('my-MM-ThihaNeural');
  const [voiceRate, setVoiceRate] = useState<number>(0);
  const [voicePitch, setVoicePitch] = useState<number>(0);
  const [originalVolume, setOriginalVolume] = useState<number>(15);
  const [dubVolume, setDubVolume] = useState<number>(100);

  // Full-width subtitle cover mask ("အကွက်အပြည့်")
  const [maskEnabled, setMaskEnabled] = useState<boolean>(false);
  const [maskHeightPct, setMaskHeightPct] = useState<number>(9);
  const [maskBottomPct, setMaskBottomPct] = useState<number>(20);
  const [maskCoverStyle, setMaskCoverStyle] = useState<SubCoverStyle>('feather');
  const [maskCoverOpacity, setMaskCoverOpacity] = useState<number>(72);

  // Extras tab
  const [aiCaptionEnabled, setAiCaptionEnabled] = useState<boolean>(true);
  const [hashtagKeyword, setHashtagKeyword] = useState<string>('');
  const [includeFyp, setIncludeFyp] = useState<boolean>(true);
  const [copyrightFx, setCopyrightFx] = useState<CopyrightEffectConfig>(DEFAULT_COPYRIGHT_EFFECT);
  const copyrightSafe = copyrightFx.enabled;

  // Gemini Manual tab
  const [manualGeminiEnabled, setManualGeminiEnabled] = useState<boolean>(false);
  const [transcriptLines, setTranscriptLines] = useState<TranscriptLine[]>([]);
  const [manualPasteText, setManualPasteText] = useState<string>('');
  const [promptCopied, setPromptCopied] = useState<boolean>(false);

  // Processing state
  const [progressPct, setProgressPct] = useState<number>(0);
  const [stepIdx, setStepIdx] = useState<number>(0);
  const [stageLabel, setStageLabel] = useState<string>(STUDIO_STEPS[0]);
  const [etaText, setEtaText] = useState<string>('~1 မိနစ်');

  // Result state
  const [recapResult, setRecapResult] = useState<RecapResult | null>(null);
  const [dubAudioUrl, setDubAudioUrl] = useState<string>('');
  const [exportedVideoUrl, setExportedVideoUrl] = useState<string>('');
  const [exportedExt, setExportedExt] = useState<string>('mp4');
  const [isExportingVideo, setIsExportingVideo] = useState<boolean>(false);
  const [exportVideoPct, setExportVideoPct] = useState<number>(0);
  const [exportVideoMsg, setExportVideoMsg] = useState<string>('');
  const [exportEngine, setExportEngine] = useState<'ffmpeg' | 'hardware' | 'browser'>('ffmpeg');
  const [autoBlurBusy, setAutoBlurBusy] = useState<boolean>(false);
  const [ttsDone, setTtsDone] = useState<number>(0);
  const [ttsTotal, setTtsTotal] = useState<number>(0);
  const [jobHistory, setJobHistory] = useState<JobHistoryItem[]>(() => loadJobHistory());
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [channelPresets, setChannelPresets] = useState<ChannelPresetTemplate[]>(() =>
    loadAllChannelPresets()
  );
  const [presetsOpen, setPresetsOpen] = useState<boolean>(false);
  const [activePresetId, setActivePresetId] = useState<string>('');
  const [newPresetName, setNewPresetName] = useState<string>('');
  const [karaokeDemoTick, setKaraokeDemoTick] = useState<number>(0);
  const [resultNeedsReexport, setResultNeedsReexport] = useState<boolean>(false);
  const dragModeRef = useRef<'blur' | 'subtitle' | null>(null);
  const hwSupported = useMemo(() => isWebCodecsSupported(), []);
  const [safeZone, setSafeZone] = useState<SafeZonePlatform>('off');
  const [voiceTone, setVoiceTone] = useState<VoiceTonePreset>('natural');
  const [sfxPreset, setSfxPreset] = useState<SfxPresetId>('none');
  const [sfxAtSec, setSfxAtSec] = useState<number>(0);
  const [sfxVolume, setSfxVolume] = useState<number>(80);
  const [audioOffsetMs, setAudioOffsetMs] = useState<number>(0);
  const [autoFitDub, setAutoFitDub] = useState<boolean>(false);

  // Thumbnail AI + Caption AI + Hashtags
  const [capturedFrameUrl, setCapturedFrameUrl] = useState<string | null>(null);
  const [thumbnailHook, setThumbnailHook] = useState<string>('');
  const [isEditingHook, setIsEditingHook] = useState<boolean>(false);
  const [selectedThumbRatio, setSelectedThumbRatio] = useState<ThumbnailRatio>('9:16');
  const [thumbDataUrls, setThumbDataUrls] = useState<Record<ThumbnailRatio, string>>({
    '9:16': '',
    '3:4': '',
    '16:9': '',
  });
  const [isRegenSocial, setIsRegenSocial] = useState<boolean>(false);
  const [captionText, setCaptionText] = useState<string>('');
  const [allHashtags, setAllHashtags] = useState<string[]>([]);
  const [activeHashtags, setActiveHashtags] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string>('');

  // Sync incoming file/range whenever drawer opens
  useEffect(() => {
    if (!open) return;
    if (initialFile) {
      setFile(initialFile);
      setRangeStartSec(Math.max(0, initialStartSec || 0));
      setRangeEndSec(initialEndSec && initialEndSec > (initialStartSec || 0) ? initialEndSec : 0);
    }
  }, [open, initialFile, initialStartSec, initialEndSec]);

  // Read duration & create local preview URL when file changes
  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      setDurationSec(0);
      return;
    }
    const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name);
    const url = URL.createObjectURL(file);
    if (!isAudio) setPreviewUrl(url);
    else setPreviewUrl('');

    readMediaDuration(file)
      .then((d) => {
        setDurationSec(d);
        if (rangeEndSec <= rangeStartSec && d > 0) {
          setRangeEndSec(d);
        }
      })
      .catch(() => setDurationSec(0));

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (exportedUrlRef.current) URL.revokeObjectURL(exportedUrlRef.current);
      if (dubUrlRef.current) URL.revokeObjectURL(dubUrlRef.current);
    };
  }, []);

  // Re-render all 3 platform thumbnails whenever frame or hook changes
  useEffect(() => {
    if (phase !== 'result') return;
    let cancelled = false;
    const renderAll = async () => {
      const next: Record<ThumbnailRatio, string> = { '9:16': '', '3:4': '', '16:9': '' };
      for (const spec of THUMBNAIL_SPECS) {
        next[spec.ratio] = await renderPlatformThumbnail(
          capturedFrameUrl,
          thumbnailHook || recapResult?.title || 'မဖြစ်မနေ ကြည့်သင့်တဲ့ အပိုင်း',
          spec.ratio,
          '#F5C542'
        );
      }
      if (!cancelled) setThumbDataUrls(next);
    };
    void renderAll();
    return () => {
      cancelled = true;
    };
  }, [phase, capturedFrameUrl, thumbnailHook, recapResult?.title]);

  const parsedManual = useMemo(
    () => parseManualGeminiPaste(manualPasteText, transcriptLines.length),
    [manualPasteText, transcriptLines.length]
  );

  const effectiveStart = Math.max(0, rangeStartSec);
  const effectiveEnd =
    rangeEndSec > effectiveStart ? rangeEndSec : durationSec > 0 ? durationSec : 0;
  const effectiveDuration = Math.max(0, effectiveEnd - effectiveStart);

  const activeBlurRegion: BlurRegionConfig = useMemo(
    () => ({
      ...DEFAULT_BLUR_REGION,
      enabled: maskEnabled,
      x: 0,
      width: 100,
      height: Math.max(4, Math.min(35, maskHeightPct)),
      y: Math.max(0, Math.min(96, 100 - maskBottomPct - maskHeightPct)),
      intensity: 16,
      coverStyle: maskCoverStyle,
      coverOpacity: maskCoverOpacity,
    }),
    [maskEnabled, maskHeightPct, maskBottomPct, maskCoverStyle, maskCoverOpacity]
  );

  const activeCopyrightFx: CopyrightEffectConfig = useMemo(
    () => ({
      ...DEFAULT_COPYRIGHT_EFFECT,
      ...copyrightFx,
      mirror: Boolean(canvas.mirror || (copyrightFx.enabled && copyrightFx.mirror)),
      zoomPercent: copyrightFx.enabled
        ? Math.max(copyrightFx.zoomPercent || 106, canvas.scalePercent)
        : 100,
    }),
    [copyrightFx, canvas.scalePercent, canvas.mirror]
  );

  const rechunkedCues = useMemo(() => {
    const base = recapResult?.srtCues || [];
    if (base.length === 0) return [];
    return rechunkCuesByWords(base, subtitleStyle.maxWordsPerCue ?? 7);
  }, [recapResult?.srtCues, subtitleStyle.maxWordsPerCue]);

  if (!open) return null;

  const isAudioOnly = file
    ? file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name)
    : false;

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? '' : prev)), 1800);
    } catch {
      setStudioError('Copy လုပ်၍မရပါ။ စာသားကို ရွေးပြီး ကိုယ်တိုင် Copy လုပ်ပေးပါ။');
    }
  };

  const handlePickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    setStudioError('');
    setStudioNotice('');
    setFile(picked);
    setRangeStartSec(0);
    setRangeEndSec(0);
    onFileSelect(picked);
    e.target.value = '';
  };

  const handlePasteLink = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt) {
        setLinkInput(txt.trim());
        setStudioError('');
      }
    } catch {
      setStudioNotice('Clipboard မှ ဖတ်၍မရပါ။ လင့်ခ်ကို ကိုယ်တိုင် paste လုပ်ပေးပါ။');
    }
  };

  const handleDownloadFromLink = async () => {
    const raw = linkInput.trim();
    setStudioError('');
    setStudioNotice('');
    if (!raw) {
      setStudioError('ဗီဒီယိုလင့်ခ်ကို အရင်ထည့်ပေးပါ။');
      return;
    }
    const controller = new AbortController();
    linkAbortRef.current?.abort();
    linkAbortRef.current = controller;
    setLinkBusy(true);
    setLinkProgress({
      percent: 3,
      platformLabel: detectLinkPlatformLabel(raw),
      message: 'လင့်ခ်ကို စစ်ဆေးနေပါသည်...',
    });
    try {
      const res = await downloadVideoFromLink(
        raw,
        (meta) => {
          setLinkProgress(meta);
        },
        controller.signal
      );
      setFile(res.file);
      setRangeStartSec(0);
      setRangeEndSec(0);
      onFileSelect(res.file);
      setStudioNotice(`${res.platformLabel}: ${res.title} ကို ရယူပြီးပါပြီ။`);
      setLinkProgress(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStudioNotice('လင့်ခ်မှ ဗီဒီယိုဆွဲယူမှုကို ရပ်တန့်လိုက်ပါပြီ။');
      } else {
        setStudioError(
          err instanceof Error && err.message
            ? err.message
            : 'လင့်ခ်မှ တိုက်ရိုက်ဆွဲယူ၍မရပါ။ ဗီဒီယိုကို စက်ထဲသိမ်းပြီး တင်ပေးပါ။'
        );
      }
      setLinkProgress(null);
    } finally {
      if (linkAbortRef.current === controller) {
        linkAbortRef.current = null;
      }
      setLinkBusy(false);
    }
  };

  const handleCancelLinkDownload = () => {
    linkAbortRef.current?.abort();
    linkAbortRef.current = null;
  };

  const handleTogglePreviewPlay = () => {
    const v = previewVideoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => undefined);
      setIsPlaying(true);
    } else {
      v.pause();
      setIsPlaying(false);
    }
  };

  const handleToggleFullscreen = () => {
    const el = previewWrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void el.requestFullscreen?.().catch(() => undefined);
    }
  };

  const cycleAspect = () => {
    const order: AspectPreset[] = ['original', '9:16', '3:4', '16:9', '1:1'];
    const idx = order.indexOf(canvas.aspect);
    onCanvasChange({ ...canvas, aspect: order[(idx + 1) % order.length] });
  };

  const synthesizeVoiceBlob = async (
    text: string,
    signal: AbortSignal,
    cues?: SrtCue[]
  ): Promise<string> => {
    const clean = text.trim().slice(0, 4800);
    if (!clean) return '';

    // Line-by-line synthesis when multiple cues exist for true progress counter (e.g. 46/136)
    const usableCues = (cues || []).filter((c) => c.text.trim().length > 0).slice(0, 140);
    if (usableCues.length >= 2) {
      setTtsDone(0);
      setTtsTotal(usableCues.length);
      const clips: Array<{ startSec: number; endSec: number; audioUrl: string }> = [];
      const tempUrls: string[] = [];
      try {
        for (let i = 0; i < usableCues.length; i++) {
          if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
          const c = usableCues[i];
          const chosenVoice =
            voiceId === 'dual-mm'
              ? i % 2 === 0
                ? 'my-MM-ThihaNeural'
                : 'my-MM-NilarNeural'
              : voiceId;
          try {
            const r = await fetch('/api/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: c.text.trim().slice(0, 400),
                voice: chosenVoice,
                ratePercent: voiceRate,
                pitchHz: voicePitch,
              }),
              signal,
            });
            if (r.ok) {
              const b = await r.blob();
              if (b.size > 0) {
                const u = URL.createObjectURL(b);
                tempUrls.push(u);
                clips.push({ startSec: c.startSec, endSec: c.endSec, audioUrl: u });
              }
            }
          } catch (err) {
            if (signal.aborted) throw err;
          }
          const doneCount = i + 1;
          setTtsDone(doneCount);
          setStageLabel(`အသံသွင်းခြင်း · ${doneCount}/${usableCues.length}`);
          setProgressPct(Math.round(64 + (doneCount / usableCues.length) * 18));
        }

        if (clips.length > 0) {
          const totalDur = Math.max(
            effectiveDuration || durationSec || 10,
            usableCues[usableCues.length - 1]?.endSec || 10
          );
          const mixed = await mixLineAudiosToWavBlob(clips, totalDur, signal);
          if (mixed && mixed.size > 0) {
            if (dubUrlRef.current) URL.revokeObjectURL(dubUrlRef.current);
            const url = URL.createObjectURL(mixed);
            dubUrlRef.current = url;
            setDubAudioUrl(url);
            return url;
          }
        }
      } finally {
        for (const u of tempUrls) URL.revokeObjectURL(u);
      }
    }

    setTtsDone(0);
    setTtsTotal(1);
    let res: Response;
    if (voiceId === 'dual-mm') {
      const chunks = clean
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 24);
      const segments = chunks.map((t, i) => ({
        text: t,
        voice: i % 2 === 0 ? 'my-MM-ThihaNeural' : 'my-MM-NilarNeural',
      }));
      res = await fetch('/api/tts/multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          segments,
          ratePercent: voiceRate,
          pitchHz: voicePitch,
        }),
        signal,
      });
    } else {
      res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: clean,
          voice: voiceId,
          ratePercent: voiceRate,
          pitchHz: voicePitch,
        }),
        signal,
      });
    }
    if (!res.ok) return '';
    setTtsDone(1);
    const blob = await res.blob();
    if (dubUrlRef.current) URL.revokeObjectURL(dubUrlRef.current);
    const url = URL.createObjectURL(blob);
    dubUrlRef.current = url;
    setDubAudioUrl(url);
    return url;
  };

  const fetchSocialMetadata = async (
    scriptText: string,
    topic: string,
    signal: AbortSignal,
    override?: { title?: string; caption?: string; hashtags?: string[] }
  ) => {
    if (override?.title || override?.caption || (override?.hashtags && override.hashtags.length > 0)) {
      const tags = (override.hashtags || []).map((t) => (t.startsWith('#') ? t : `#${t}`));
      if (includeFyp && !tags.some((t) => t.toLowerCase() === '#fyp')) tags.unshift('#fyp');
      setThumbnailHook(override.title || thumbnailHook || topic.slice(0, 32));
      setCaptionText(override.caption || '');
      setAllHashtags(tags);
      setActiveHashtags(tags);
      return;
    }

    if (!aiCaptionEnabled) {
      setThumbnailHook(topic.slice(0, 34) || 'မဖြစ်မနေ ကြည့်သင့်တဲ့ အပိုင်း');
      return;
    }

    try {
      const platform =
        canvas.aspect === '16:9' ? 'youtube' : canvas.aspect === '3:4' ? 'tiktok' : 'facebook';
      const res = await fetch('/api/tools/title-caption', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scriptText: scriptText.slice(0, 7000),
          topic: `${topic}${hashtagKeyword.trim() ? ` | Focus keyword: ${hashtagKeyword.trim()}` : ''}`,
          platform,
        }),
        signal,
      });
      if (!res.ok) throw new Error('CAPTION_FAILED');
      const data = (await res.json()) as {
        titles?: string[];
        caption?: string;
        thumbnailHook?: string;
        hashtags?: string[];
      };
      const tags = Array.isArray(data.hashtags) ? data.hashtags : [];
      if (includeFyp && !tags.some((t) => t.toLowerCase() === '#fyp')) {
        tags.unshift('#fyp');
      }
      setThumbnailHook(data.thumbnailHook || data.titles?.[0] || topic.slice(0, 34));
      setCaptionText(data.caption || '');
      setAllHashtags(tags);
      setActiveHashtags(tags);
    } catch {
      const fallbackTags = ['#MiniRecap', '#MyanmarRecap'];
      if (includeFyp) fallbackTags.unshift('#fyp');
      if (hashtagKeyword.trim()) {
        fallbackTags.push(`#${hashtagKeyword.trim().replace(/\s+/g, '')}`);
      }
      setThumbnailHook(topic.slice(0, 34) || 'မဖြစ်မနေ ကြည့်သင့်တဲ့ အပိုင်း');
      setCaptionText('');
      setAllHashtags(fallbackTags);
      setActiveHashtags(fallbackTags);
    }
  };

  const fetchRecapOnce = async (
    requestBody: Record<string, unknown>,
    signal: AbortSignal,
    onProg?: (pct: number, msg: string) => void
  ): Promise<RecapResult> => {
    const res = await fetch('/api/recap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
      signal,
    });
    if (!res.ok || !res.body) {
      throw new Error('ဆာဗာသို့ ချိတ်ဆက်ရာတွင် အမှားဖြစ်သွားပါသည်။');
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const l of lines) {
        const t = l.trim();
        if (!t) continue;
        try {
          const ev = JSON.parse(t) as {
            type: string;
            percent?: number;
            message?: string;
            data?: RecapResult;
          };
          if (ev.type === 'progress') onProg?.(ev.percent ?? 0, ev.message ?? '');
          else if (ev.type === 'result' && ev.data) return ev.data;
          else if (ev.type === 'error') throw new Error(ev.message || 'Recap မအောင်မြင်ပါ။');
        } catch (parseErr) {
          if (parseErr instanceof Error && parseErr.message !== 'Unexpected end of JSON input') {
            if (!t.startsWith('{')) continue;
            throw parseErr;
          }
        }
      }
    }
    throw new Error('လုပ်ဆောင်မှု ပြတ်တောက်သွားပါသည်။');
  };

  const finalizePipeline = async (
    finalRecap: RecapResult,
    signal: AbortSignal,
    overrideSocial?: { title?: string; caption?: string; hashtags?: string[] }
  ) => {
    // Step 4: Edge TTS Dubbing (with live line-by-line counter)
    setStepIdx(3);
    setProgressPct(64);
    setTtsDone(0);
    setTtsTotal(finalRecap.srtCues.length || 1);
    setStageLabel(STUDIO_STEPS[3]);
    setEtaText('~35 စက္ကန့်');
    const fullText = finalRecap.paragraphs.join('\n\n');
    await synthesizeVoiceBlob(fullText, signal, finalRecap.srtCues).catch(() => '');

    // Step 5: Thumbnail Frame + AI Caption/Hashtags
    setStepIdx(4);
    setProgressPct(84);
    setStageLabel(STUDIO_STEPS[4]);
    setEtaText('~15 စက္ကန့်');

    let thumbFrame: string | null = null;
    if (file && !isAudioOnly) {
      thumbFrame = await captureVideoFrameDataUrl(
        file,
        effectiveStart + Math.max(0.5, effectiveDuration * 0.25)
      );
      setCapturedFrameUrl(thumbFrame);
    }
    await fetchSocialMetadata(fullText, finalRecap.title || initialTitle || file?.name || 'Mini Recap', signal, overrideSocial);

    // Step 6: Ready! + Save to Job History
    setStepIdx(5);
    setProgressPct(100);
    setStageLabel(STUDIO_STEPS[5]);
    setEtaText('ပြီးစီးပါပြီ');
    setResultNeedsReexport(false);

    const updatedHistory = saveJobHistoryItem({
      title: overrideSocial?.title || finalRecap.title || file?.name || 'Mini Recap',
      fileName: file?.name || 'video.mp4',
      durationSec: Math.round(effectiveDuration || finalRecap.durationSec || 0),
      outputLang,
      thumbnailHook: overrideSocial?.title || finalRecap.title,
      thumbnailPreview: thumbFrame && thumbFrame.length < 180_000 ? thumbFrame : undefined,
      caption: overrideSocial?.caption,
      hashtags: overrideSocial?.hashtags,
      result: finalRecap,
    });
    setJobHistory(updatedHistory);

    setRecapResult(finalRecap);
    onApplyRecapResult(finalRecap);
    setPhase('result');
  };

  const handleAutoDetectBlur = async () => {
    if (!file || isAudioOnly || autoBlurBusy) return;
    setAutoBlurBusy(true);
    setStudioError('');
    try {
      const detected = await detectSubtitleBlurBand(file, effectiveStart, effectiveEnd);
      setMaskEnabled(true);
      setMaskCoverStyle('feather');
      setMaskHeightPct(detected.heightPct);
      setMaskBottomPct(detected.bottomPct);
      setStudioNotice(
        detected.found
          ? `Auto Blur ရှာတွေ့ပါပြီ · အမြင့် ${detected.heightPct}% · အောက်ခြေမှ ${detected.bottomPct}% (${detected.confidence}%)`
          : `စာတန်းနေရာ အတိအကျမတွေ့သဖြင့် ပုံမှန်နေရာ (အမြင့် ${detected.heightPct}% · အောက်ခြေမှ ${detected.bottomPct}%) ထားပေးထားပါတယ်။`
      );
    } catch {
      setStudioError('Auto Blur ရှာရာတွင် အဆင်မပြေပါ။ Slider ဖြင့် ကိုယ်တိုင်ချိန်ညှိနိုင်ပါသည်။');
    } finally {
      setAutoBlurBusy(false);
    }
  };

  const handleRestoreHistoryItem = (item: JobHistoryItem) => {
    setRecapResult(item.result);
    setThumbnailHook(item.thumbnailHook || item.title);
    if (item.thumbnailPreview) setCapturedFrameUrl(item.thumbnailPreview);
    if (item.caption) setCaptionText(item.caption);
    if (item.hashtags && item.hashtags.length > 0) {
      setAllHashtags(item.hashtags);
      setActiveHashtags(item.hashtags);
    }
    setExportedVideoUrl('');
    setHistoryOpen(false);
    setPhase('result');
    setStudioNotice(`Job History မှ "${item.title}" ကို ပြန်ဖွင့်ပြီးပါပြီ။`);
  };

  const handlePreviewPointerMove = (clientY: number) => {
    const mode = dragModeRef.current;
    const wrap = previewWrapRef.current;
    if (!mode || !wrap) return;
    const rect = wrap.getBoundingClientRect();
    if (rect.height <= 0) return;
    const pctFromTop = Math.max(4, Math.min(96, ((clientY - rect.top) / rect.height) * 100));
    if (mode === 'subtitle') {
      onSubtitleStyleChange({
        ...subtitleStyle,
        position: 'custom',
        customYPercent: Math.round(pctFromTop),
      });
    } else if (mode === 'blur') {
      const centerFromBottom = 100 - pctFromTop;
      const nextBottom = Math.round(
        Math.max(0, Math.min(55, centerFromBottom - maskHeightPct / 2))
      );
      setMaskBottomPct(nextBottom);
    }
  };

  const handleStart = async () => {
    setStudioError('');
    setStudioNotice('');

    if (!file) {
      setStudioError('ဗီဒီယိုဖိုင်ကို အရင်ရွေးချယ်ပေးပါ။');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    setPhase('processing');
    setStepIdx(0);
    setProgressPct(6);
    setStageLabel(STUDIO_STEPS[0]);
    const approxMin = Math.max(1, Math.ceil((effectiveDuration || 60) / 90));
    setEtaText(`~${approxMin} မိနစ်`);

    try {
      const start = effectiveStart;
      const end = effectiveEnd > start ? effectiveEnd : durationSec || 60;
      const span = Math.max(1, end - start);

      // Step 1: Prepare audio slices on-device (supports up to 4 hours safely in 180s slices)
      const MAX_SLICE = MAX_VIDEO_DURATION_SEC;
      const windows: Array<{ startSec: number; endSec: number }> = [];
      let cursor = start;
      while (cursor < end - 0.5) {
        const nextEnd = Math.min(end, cursor + MAX_SLICE);
        windows.push({ startSec: Number(cursor.toFixed(1)), endSec: Number(nextEnd.toFixed(1)) });
        cursor = nextEnd;
      }
      if (windows.length === 0) windows.push({ startSec: 0, endSec: span });

      // MANUAL GEMINI MODE: extract transcript lines first and pause for paste-back!
      if (manualGeminiEnabled) {
        setStepIdx(1);
        setProgressPct(22);
        setStageLabel('စာသားထုတ်ယူနေပါသည်...');
        const collected: TranscriptLine[] = [];

        for (let i = 0; i < windows.length; i++) {
          const w = windows[i];
          const payload = await prepareMediaPayload(file, w.endSec - w.startSec, {
            startSec: w.startSec,
            endSec: w.endSec,
          });
          const res = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: payload.mode,
              engine,
              base64: payload.base64,
              mimeType: payload.mimeType,
              durationSec: payload.durationSec,
            }),
            signal: controller.signal,
          });
          const data = (await res.json().catch(() => null)) as {
            transcript?: string;
            error?: string;
          } | null;
          if (!res.ok || !data?.transcript) {
            throw new Error(data?.error || 'စာသားထုတ်ယူ၍မရပါ။');
          }
          const sliceLines = parseTranscriptToLines(data.transcript, w.endSec - w.startSec);
          sliceLines.forEach((sl) => {
            const shiftedStart = w.startSec + sl.startSec;
            const shiftedEnd = w.startSec + sl.endSec;
            collected.push({
              id: collected.length + 1,
              timeLabel: formatShortTime(shiftedStart),
              startSec: Number(shiftedStart.toFixed(1)),
              endSec: Number(shiftedEnd.toFixed(1)),
              text: sl.text,
            });
          });
          setProgressPct(Math.round(22 + ((i + 1) / windows.length) * 65));
        }

        if (collected.length === 0) {
          throw new Error('ဤဗီဒီယိုတွင် စကားပြောစာသား ရှာမတွေ့ပါ။');
        }
        setTranscriptLines(collected);
        setManualPasteText('');
        setPromptCopied(false);
        setPhase('manual-gemini');
        return;
      }

      // AUTOMATIC MODE: Transcribe + Translate/Recap across all 180s slices
      const allParagraphs: string[] = [];
      const allTranscripts: string[] = [];
      let detectedLanguage = '';
      let title = initialTitle || file.name.replace(/\.[^.]+$/, '');
      let engineUsed: RecapResult['engineUsed'] = engine;

      for (let i = 0; i < windows.length; i++) {
        const w = windows[i];
        setStepIdx(1);
        setProgressPct(Math.round(11 + (i / windows.length) * 20));
        setStageLabel(
          windows.length > 1
            ? `အသံခွဲထုတ်နေသည် (${i + 1}/${windows.length})...`
            : STUDIO_STEPS[1]
        );
        const payload = await prepareMediaPayload(file, w.endSec - w.startSec, {
          startSec: w.startSec,
          endSec: w.endSec,
        });

        setStepIdx(2);
        setStageLabel(
          windows.length > 1
            ? `ဘာသာပြန်နေသည် (${i + 1}/${windows.length})...`
            : STUDIO_STEPS[2]
        );
        const subRecap = await fetchRecapOnce(
          {
            mode: payload.mode,
            engine,
            targetLang: outputLang,
            stylePreset: studioMode === 'subtitle' ? 'news' : stylePreset,
            glossary: `${characterNotes.trim()}${sourceLang !== 'auto' ? `\nSource language hint: ${sourceLang}` : ''}`.trim(),
            base64: payload.base64,
            mimeType: payload.mimeType,
            durationSec: payload.durationSec,
            fileName: file.name,
          },
          controller.signal,
          (subPct, msg) => {
            const mapped = Math.round(15 + ((i + subPct / 100) / windows.length) * 48);
            setProgressPct(Math.max(15, Math.min(63, mapped)));
            if (msg) setStageLabel(msg);
          }
        );

        if (i === 0 && subRecap.title) title = subRecap.title;
        if (!detectedLanguage && subRecap.detectedLanguage) detectedLanguage = subRecap.detectedLanguage;
        if (subRecap.engineUsed) engineUsed = subRecap.engineUsed;
        allParagraphs.push(...subRecap.paragraphs);
        if (subRecap.transcript) allTranscripts.push(subRecap.transcript);
      }

      const rawCues = buildCuesFromParts([
        {
          startSec: 0,
          endSec: Math.max(4, span),
          text: allParagraphs.join('\n\n'),
        },
      ]);
      const cues = rechunkCuesByWords(rawCues, subtitleStyle.maxWordsPerCue ?? 7);

      const merged: RecapResult = {
        title,
        paragraphs: allParagraphs,
        transcript: allTranscripts.join('\n\n'),
        detectedLanguage,
        durationSec: Math.round(span),
        srtCues: cues,
        srtContent: buildSrtContent(cues),
        sourceLabel: file.name,
        engineUsed,
      };

      await finalizePipeline(merged, controller.signal);
    } catch (err) {
      if (controller.signal.aborted) {
        setPhase('configure');
        setStudioNotice('လုပ်ဆောင်မှုကို ရပ်တန့်လိုက်ပါပြီ။');
        return;
      }
      setPhase('configure');
      setStudioError(
        err instanceof Error ? err.message : 'လုပ်ဆောင်မှု မအောင်မြင်ပါ။ ပြန်လည်ကြိုးစားပေးပါ။'
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const handleCopyPromptAndOpenGemini = async () => {
    const prompt = buildGeminiManualPrompt(
      transcriptLines,
      outputLang,
      aiCaptionEnabled,
      hashtagKeyword,
      includeFyp,
      characterNotes
    );
    await handleCopy(prompt, 'gemini-prompt');
    setPromptCopied(true);
  };

  const handleContinueFromManualGemini = async () => {
    if (parsedManual.lines.length === 0) {
      setStudioError('Gemini မှ ရလာသော ဘာသာပြန်စာသားကို paste လုပ်ပေးပါ။');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setStudioError('');
    setPhase('processing');
    setStepIdx(2);
    setProgressPct(55);
    setStageLabel('စာသားများကို ချိတ်ဆက်ပြင်ဆင်နေပါသည်...');
    setEtaText('~40 စက္ကန့်');

    try {
      const cues: SrtCue[] = parsedManual.lines.map((txt, idx) => {
        const ref = transcriptLines[idx];
        const fallbackStart = idx * 3.5;
        return {
          index: idx + 1,
          startSec: ref ? Math.max(0, ref.startSec - effectiveStart) : fallbackStart,
          endSec: ref
            ? Math.max(0.8, ref.endSec - effectiveStart)
            : fallbackStart + 3.5,
          text: txt,
          originalText: ref?.text,
        };
      });

      const merged: RecapResult = {
        title: parsedManual.title || initialTitle || file?.name.replace(/\.[^.]+$/, '') || 'Gemini Recap',
        paragraphs: parsedManual.lines,
        transcript: transcriptLines.map((l) => l.text).join('\n'),
        detectedLanguage: '',
        durationSec: Math.round(effectiveDuration || cues[cues.length - 1]?.endSec || 0),
        srtCues: cues,
        srtContent: buildSrtContent(rechunkCuesByWords(cues, subtitleStyle.maxWordsPerCue ?? 7)),
        sourceLabel: file?.name || 'Manual Gemini',
        engineUsed: 'manual',
      };

      await finalizePipeline(merged, controller.signal, {
        title: parsedManual.title,
        caption: parsedManual.caption,
        hashtags: parsedManual.hashtags,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        setPhase('manual-gemini');
        return;
      }
      setPhase('manual-gemini');
      setStudioError(
        err instanceof Error ? err.message : 'ဆက်လက်လုပ်ဆောင်ရာတွင် အမှားဖြစ်သွားပါသည်။'
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase('configure');
    setStudioNotice('လုပ်ဆောင်မှုကို ရပ်တန့်လိုက်ပါပြီ။');
  };

  const handleRegenerateSocial = async () => {
    if (!recapResult || isRegenSocial) return;
    setIsRegenSocial(true);
    const controller = new AbortController();
    try {
      await fetchSocialMetadata(
        recapResult.paragraphs.join('\n\n'),
        recapResult.title,
        controller.signal
      );
    } finally {
      setIsRegenSocial(false);
    }
  };

  const handleToggleHashtag = (tag: string) => {
    setActiveHashtags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const turboFfmpegBlockedReason =
    !capabilities.ffmpegReady
      ? 'Server FFmpeg မအဆင်သင့်သေးသဖြင့် Browser 1× စနစ်ဖြင့် ထုတ်ပေးပါမည်။'
      : bgm.enabled && bgm.useBuiltIn && !bgmFile
        ? 'Built-in Ambient BGM သုံးထားသဖြင့် Browser 1× စနစ်ဖြင့် ထုတ်ပေးပါမည်။'
        : '';
  const willUseHardware = exportEngine === 'hardware' && hwSupported;
  const willUseTurboFfmpeg = exportEngine === 'ffmpeg' && !turboFfmpegBlockedReason;

  const handleExportBurned = async (overrideOpts?: { blurEnabled?: boolean; subVisible?: boolean }) => {
    if (!file || !recapResult || isExportingVideo) return;
    setIsExportingVideo(true);
    setExportVideoPct(2);
    setResultNeedsReexport(false);
    setExportVideoMsg(
      willUseHardware
        ? 'Hardware Render (ဖုန်း/PC) ပြင်ဆင်နေပါသည်...'
        : willUseTurboFfmpeg
          ? 'Turbo FFmpeg ပြင်ဆင်နေပါသည်...'
          : 'Browser Export စတင်နေပါသည်...'
    );
    setStudioError('');

    const controller = new AbortController();
    abortRef.current = controller;

    const effBlur =
      overrideOpts?.blurEnabled !== undefined
        ? { ...activeBlurRegion, enabled: overrideOpts.blurEnabled }
        : activeBlurRegion;
    const effSubStyle =
      overrideOpts?.subVisible !== undefined
        ? { ...subtitleStyle, visible: overrideOpts.subVisible }
        : subtitleStyle;

    try {
      const resolution: ExportResolution = exportResolution;
      const exportOpts = {
        videoFile: file,
        startSec: effectiveStart,
        endSec: effectiveEnd > effectiveStart ? effectiveEnd : durationSec || 60,
        dubAudioUrl: dubAudioUrl || undefined,
        cues: rechunkedCues.length > 0 ? rechunkedCues : recapResult.srtCues,
        subtitleStyle: effSubStyle,
        watermark,
        watermarkLogoUrl,
        blurRegion: effBlur,
        copyrightEffect: activeCopyrightFx,
        originalVolume,
        dubVolume,
        voiceTone,
        sfxPreset,
        sfxAtSec,
        sfxVolume,
        audioOffsetMs,
        autoFitDub,
        bgmFile,
        bgmEnabled: bgm.enabled,
        bgmUseBuiltIn: bgm.useBuiltIn,
        bgmVolume: bgm.volume,
        bgmAutoDuck: bgm.autoDuck,
        copyrightProtect: copyrightSafe,
        canvasSettings: canvas,
        resolution,
        onProgress: (pct: number, msg: string) => {
          setExportVideoPct(pct);
          if (msg) setExportVideoMsg(msg);
        },
        signal: controller.signal,
      };

      const exported = willUseHardware
        ? await exportWithWebCodecsHardware(exportOpts)
        : willUseTurboFfmpeg
          ? await exportWithTurboFfmpeg(exportOpts, (meta) => {
              setExportVideoPct(meta.percent);
              setExportVideoMsg(meta.message);
            })
          : await exportBurnedVideo(exportOpts);

      if (exportedUrlRef.current) URL.revokeObjectURL(exportedUrlRef.current);
      const url = URL.createObjectURL(exported.blob);
      exportedUrlRef.current = url;
      setExportedVideoUrl(url);
      setExportedExt(exported.ext);
      setStudioNotice(
        willUseHardware
          ? `Hardware MP4 Render (.${exported.ext}) ဖုန်း/စက်ပေါ်မှာ အောင်မြင်စွာ ထုတ်ပြီးပါပြီ။`
          : willUseTurboFfmpeg
            ? `Turbo FFmpeg ဖြင့် ဗီဒီယို (.${exported.ext}) အဆင်သင့် ထုတ်ယူပြီးပါပြီ။`
            : `ဗီဒီယို (.${exported.ext}) အဆင်သင့် ထုတ်ယူပြီးပါပြီ။`
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setStudioError(
          err instanceof Error ? err.message : 'ဗီဒီယို Export ထုတ်ရာတွင် အမှားဖြစ်သွားပါသည်။'
        );
      }
    } finally {
      setIsExportingVideo(false);
      setExportVideoMsg('');
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const handleResetNewVideo = () => {
    abortRef.current?.abort();
    setFile(null);
    setRecapResult(null);
    setExportedVideoUrl('');
    setCapturedFrameUrl(null);
    setPhase('configure');
    setActiveTab('video');
    setStudioError('');
    setStudioNotice('');
  };

  const previewAspectClass =
    canvas.aspect === '9:16'
      ? 'aspect-[9/16] max-h-[340px] mx-auto'
      : canvas.aspect === '3:4'
        ? 'aspect-[3/4] max-h-[340px] mx-auto'
        : canvas.aspect === '16:9'
          ? 'aspect-video'
          : canvas.aspect === '1:1'
            ? 'aspect-square max-h-[300px] mx-auto'
            : 'aspect-video';

  const subPos = subtitleStyle.position || 'bottom';
  const subTopStyle =
    subPos === 'top'
      ? { top: '12%' }
      : subPos === 'middle'
        ? { top: '50%', transform: 'translateY(-50%)' }
        : subPos === 'custom'
          ? { top: `${subtitleStyle.customYPercent ?? 72}%`, transform: 'translateY(-50%)' }
          : { bottom: '12%' };

  // Animate karaoke highlight demo on the live preview pill whenever karaoke mode is enabled
  useEffect(() => {
    if (!open || phase !== 'configure' || !subtitleStyle.karaoke) return;
    const id = window.setInterval(() => {
      setKaraokeDemoTick((t) => (t + 1) % 1000);
    }, 520);
    return () => window.clearInterval(id);
  }, [open, phase, subtitleStyle.karaoke]);

  const handleApplyChannelPreset = (preset: ChannelPresetTemplate) => {
    onSubtitleStyleChange({ ...preset.subtitleStyle });
    onWatermarkChange({ ...watermark, ...preset.watermark });
    onCanvasChange({
      ...canvas,
      aspect: preset.canvasAspect,
      fit: preset.canvasFit,
    });
    setSafeZone(preset.safeZone);
    setMaskEnabled(preset.maskEnabled);
    setMaskCoverStyle(preset.maskCoverStyle);
    setMaskHeightPct(preset.maskHeightPct);
    setMaskBottomPct(preset.maskBottomPct);
    setMaskCoverOpacity(preset.maskCoverOpacity);
    setVoiceTone(preset.voiceTone);
    setSfxPreset(preset.sfxPreset);
    setOriginalVolume(preset.originalVolume);
    setDubVolume(preset.dubVolume);
    setAudioOffsetMs(preset.audioOffsetMs);
    setAutoFitDub(preset.autoFitDub);
    setCopyrightFx((prev) => ({ ...prev, enabled: preset.copyrightProtect }));
    setActivePresetId(preset.id);
    setPresetsOpen(false);
    setStudioNotice(`"${preset.name}" Channel Preset အသုံးပြုပြီးပါပြီ ✓`);
  };

  const handleSaveChannelPreset = () => {
    const trimmed = newPresetName.trim();
    if (!trimmed) return;
    const updated = saveCustomChannelPreset({
      name: trimmed,
      tagline: `${canvas.aspect} · ${subtitleStyle.karaoke ? 'Karaoke' : 'Classic'} · ${voiceTone}`,
      subtitleStyle: { ...subtitleStyle },
      watermark: { ...watermark },
      canvasAspect: canvas.aspect,
      canvasFit: canvas.fit,
      safeZone,
      maskEnabled,
      maskCoverStyle,
      maskHeightPct,
      maskBottomPct,
      maskCoverOpacity,
      voiceTone,
      sfxPreset,
      originalVolume,
      dubVolume,
      audioOffsetMs,
      autoFitDub,
      copyrightProtect: copyrightSafe,
    });
    setChannelPresets(updated);
    const created = updated.find((p) => !p.isBuiltIn && p.name === trimmed);
    if (created) setActivePresetId(created.id);
    setNewPresetName('');
    setStudioNotice(`"${trimmed}" Preset ကို သိမ်းဆည်းပြီးပါပြီ ✓`);
  };

  const previewSampleTokens = useMemo(
    () =>
      subtitleStyle.karaoke
        ? splitBurmeseKaraokeTokens('မြန်မာ စာတန်းထိုး နမူနာ')
        : ['မြန်မာ စာတန်းထိုး နမူနာ'],
    [subtitleStyle.karaoke]
  );

  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - Math.max(0, Math.min(100, progressPct)) / 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Recap Studio"
      className="fixed inset-0 z-50 flex flex-col bg-canvas text-ink overflow-y-auto"
    >
      {/* Hidden pickers */}
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,audio/*,.mp4,.mov,.mkv,.webm,.m4v,.mp3,.wav,.m4a"
        onChange={handlePickFile}
        className="sr-only"
      />
      <input
        ref={logoInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const picked = e.target.files?.[0] || null;
          onWatermarkLogoSelect(picked);
          if (picked && !watermark.enabled) onWatermarkChange({ ...watermark, enabled: true });
          e.target.value = '';
        }}
        className="sr-only"
      />
      <input
        ref={bgmInputRef}
        type="file"
        accept="audio/*"
        onChange={(e) => {
          const picked = e.target.files?.[0] || null;
          onBgmFileSelect(picked);
          if (picked) onBgmChange({ ...bgm, enabled: true, useBuiltIn: false });
          e.target.value = '';
        }}
        className="sr-only"
      />

      {/* Obsidian sticky top header */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-obsidian px-3.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (phase === 'result' || phase === 'manual-gemini') setPhase('configure');
              else if (phase === 'processing') handleCancel();
              else onClose();
            }}
            aria-label="နောက်သို့"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 text-stone-200 hover:bg-white/10 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-bold text-gold-bright sm:text-base">
              Recap Studio
            </h2>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setPresetsOpen(true)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-gold/40 bg-gold/10 px-2.5 text-[11px] font-bold text-gold-bright hover:bg-gold/20 whitespace-nowrap cursor-pointer sm:text-xs"
          >
            <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Presets</span>
          </button>
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-[11px] font-bold text-stone-200 hover:border-gold/50 hover:text-gold-bright whitespace-nowrap cursor-pointer sm:text-xs"
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">History{jobHistory.length > 0 ? ` (${jobHistory.length})` : ''}</span>
            <span className="sm:hidden">{jobHistory.length}</span>
          </button>
          {onOpenManualEditor ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenManualEditor();
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-gold/45 bg-gold/10 px-2.5 text-[11px] font-bold text-gold-bright hover:bg-gold/20 whitespace-nowrap cursor-pointer sm:text-xs"
            >
              <Film className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Manual တည်းဖြတ်ခြင်း</span>
              <span className="sm:hidden">Edit</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="ပိတ်မယ်"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 text-stone-200 hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Alerts */}
      <div className="mx-auto w-full max-w-2xl px-4 pt-3 sm:px-6 empty:hidden">
        {studioError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">{studioError}</span>
            <button type="button" onClick={() => setStudioError('')} className="cursor-pointer">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
        {studioNotice ? (
          <div className="mt-2 flex items-start gap-2 rounded-xl border border-gold/40 bg-gold-tint px-3.5 py-2 text-xs font-medium text-ink">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
            <span className="flex-1">{studioNotice}</span>
            <button type="button" onClick={() => setStudioNotice('')} className="cursor-pointer">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      {/* =================================================================== */}
      {/* PHASE 1: CONFIGURE (5 TABS + LIVE PREVIEW)                          */}
      {/* =================================================================== */}
      {phase === 'configure' ? (
        <>
          <div className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 py-4 pb-28 sm:px-6 sm:py-5">
            {/* Upload / Live Preview Box */}
            {!file ? (
              <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 space-y-3 shadow-[0_1px_2px_rgba(18,17,15,0.04)]">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex min-h-[156px] w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-canvas/70 px-4 py-6 text-center transition-colors hover:border-gold hover:bg-gold-tint/40 cursor-pointer"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-obsidian text-gold-bright">
                    <Upload className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-bold text-ink">Video ဖိုင် ရွေးပါ</p>
                  <p className="text-xs text-ink-muted">MP4, MOV, MKV, WebM · စက်ထဲတွင်သာ သိမ်းဆည်းမည်</p>
                </button>

                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Link2
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        inputMode="url"
                        value={linkInput}
                        disabled={linkBusy}
                        onChange={(e) => setLinkInput(e.target.value)}
                        placeholder="RedNote / FB / TikTok / YT / MP4 (Share Text အပါအဝင်)"
                        className="min-h-[42px] w-full rounded-xl border border-line-strong bg-canvas/50 pl-9 pr-3 text-xs text-ink focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30 disabled:opacity-60 sm:text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={linkBusy}
                      onClick={handlePasteLink}
                      className="min-h-[42px] shrink-0 rounded-xl border border-line-strong bg-canvas px-3 text-xs font-semibold text-ink hover:bg-surface-muted disabled:opacity-50 cursor-pointer"
                    >
                      Paste
                    </button>
                    {linkBusy ? (
                      <button
                        type="button"
                        onClick={handleCancelLinkDownload}
                        className="inline-flex min-h-[42px] shrink-0 items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 text-xs font-bold text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>ရပ်မယ်</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleDownloadFromLink}
                        className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-obsidian px-3.5 text-xs font-bold text-gold-bright hover:bg-obsidian-soft cursor-pointer"
                      >
                        <span>ဒေါင်းမည်</span>
                      </button>
                    )}
                  </div>
                  {detectLinkPlatformLabel(linkInput) && !linkBusy ? (
                    <p className="text-[11px] font-medium text-gold-bright">
                      Detected: {detectLinkPlatformLabel(linkInput)}
                    </p>
                  ) : null}
                  {linkBusy && linkProgress ? (
                    <div className="space-y-1.5 rounded-xl border border-gold/25 bg-gold-soft/40 p-2.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-ink">
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <Loader2 className="h-3 w-3 shrink-0 animate-subtle-spin text-gold-bright" />
                          <span className="truncate">{linkProgress.message}</span>
                        </span>
                        <span className="shrink-0 tabular-nums text-gold-bright">
                          {linkProgress.percent}%
                          {linkProgress.speedText ? ` · ${linkProgress.speedText}` : ''}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                        <div
                          className="h-full rounded-full bg-gold transition-all duration-300"
                          style={{ width: `${Math.max(4, Math.min(100, linkProgress.percent))}%` }}
                        />
                      </div>
                    </div>
                  ) : null}
                  <p className="text-[11px] leading-relaxed text-ink-muted">
                    RedNote (Xiaohongshu share text အပါအဝင်) · Facebook · TikTok · YouTube · Instagram · Bilibili · Douyin · MP4 တိုက်ရိုက် ဆွဲယူနိုင်ပါသည်။
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-line bg-surface p-3.5 sm:p-4 space-y-3 shadow-[0_1px_2px_rgba(18,17,15,0.04)]">
                {/* Live Video Preview Frame */}
                <div
                  ref={previewWrapRef}
                  className={`relative w-full overflow-hidden rounded-xl bg-obsidian ${previewAspectClass}`}
                >
                  {previewUrl && !isAudioOnly ? (
                    <>
                      {canvas.background === 'blur' ? (
                        <video
                          src={previewUrl}
                          muted
                          playsInline
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-xl"
                        />
                      ) : null}
                      <video
                        ref={previewVideoRef}
                        src={previewUrl}
                        playsInline
                        preload="metadata"
                        onClick={handleTogglePreviewPlay}
                        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                        onPlay={() => setIsPlaying(true)}
                        onPause={() => setIsPlaying(false)}
                        style={{
                          transform: `scale(${(copyrightFx.enabled ? Math.max(copyrightFx.zoomPercent || 106, canvas.scalePercent) : canvas.scalePercent) / 100}) ${canvas.mirror || (copyrightFx.enabled && copyrightFx.mirror) ? 'scaleX(-1)' : ''} ${copyrightFx.enabled && copyrightFx.microTiltDeg ? `rotate(${copyrightFx.microTiltDeg}deg)` : ''}`,
                          filter: copyrightFx.enabled
                            ? `contrast(${copyrightFx.contrast}%) saturate(${copyrightFx.saturate}%) brightness(${copyrightFx.brightness}%) hue-rotate(${copyrightFx.hueRotate}deg)`
                            : undefined,
                        }}
                        className={`relative z-10 h-full w-full cursor-pointer transition-transform duration-150 ${
                          canvas.fit === 'fill' ? 'object-cover' : 'object-contain'
                        }`}
                      />
                    </>
                  ) : (
                    <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 text-stone-300">
                      <Music className="h-8 w-8 text-gold-bright" aria-hidden="true" />
                      <p className="px-4 text-center text-xs font-medium">{file.name}</p>
                    </div>
                  )}

                  {/* Dual-Screen Split Layout live preview overlay */}
                  {canvas.splitLayout === 'dual-top-bottom' ? (
                    <div className="pointer-events-none absolute inset-0 z-[12] flex flex-col">
                      <div style={{ height: `${Math.max(40, Math.min(70, canvas.splitRatio ?? 54))}%` }} />
                      <div className="h-[3px] w-full bg-gold/90" />
                      <div className="flex flex-1 items-center justify-center bg-black/55 px-4 backdrop-blur-md">
                        <p className="text-center text-sm font-bold text-gold-bright drop-shadow">
                          {canvas.splitTitle?.trim() || 'Dual-Screen Title Card'}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  {/* Full-width Mask Cover Bar ("အကွက်အပြည့်") */}
                  {maskEnabled ? (() => {
                    const op = Math.max(0.25, Math.min(0.96, maskCoverOpacity / 100));
                    const styleObj =
                      maskCoverStyle === 'dark-bar'
                        ? { background: `rgba(8,9,13,${op})` }
                        : maskCoverStyle === 'gradient-bar'
                          ? {
                              backdropFilter: 'blur(12px)',
                              WebkitBackdropFilter: 'blur(12px)',
                              background: `linear-gradient(180deg, rgba(8,9,13,${(op * 0.2).toFixed(2)}) 0%, rgba(8,9,13,${op.toFixed(2)}) 22%, rgba(8,9,13,${op.toFixed(2)}) 78%, rgba(8,9,13,${(op * 0.2).toFixed(2)}) 100%)`,
                            }
                          : maskCoverStyle === 'feather'
                            ? {
                                backdropFilter: 'blur(14px)',
                                WebkitBackdropFilter: 'blur(14px)',
                                background: `linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,${(op * 0.48).toFixed(2)}) 24%, rgba(0,0,0,${(op * 0.48).toFixed(2)}) 76%, rgba(0,0,0,0) 100%)`,
                              }
                            : {
                                backdropFilter: 'blur(12px)',
                                WebkitBackdropFilter: 'blur(12px)',
                                background: 'rgba(0,0,0,0.28)',
                              };
                    return (
                      <div
                        style={{
                          height: `${maskHeightPct}%`,
                          bottom: `${maskBottomPct}%`,
                          ...styleObj,
                        }}
                        onPointerDown={(e) => {
                          dragModeRef.current = 'blur';
                          e.currentTarget.setPointerCapture(e.pointerId);
                        }}
                        onPointerMove={(e) => {
                          if (dragModeRef.current === 'blur') handlePreviewPointerMove(e.clientY);
                        }}
                        onPointerUp={(e) => {
                          if (dragModeRef.current === 'blur') {
                            dragModeRef.current = null;
                            try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ }
                          }
                        }}
                        onPointerCancel={() => { dragModeRef.current = null; }}
                        title="အပေါ်/အောက် ဆွဲရွှေ့နိုင်သည်"
                        className="group absolute inset-x-0 z-15 flex items-center justify-center border-y border-dashed border-gold/60 touch-none cursor-ns-resize select-none"
                      >
                        <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[9px] font-semibold text-gold-bright opacity-85 group-hover:opacity-100">
                          <GripHorizontal className="h-3 w-3" aria-hidden="true" />
                          <span>Blur ဆွဲရွှေ့</span>
                        </span>
                      </div>
                    );
                  })() : null}

                  {/* Circular Logo & Watermark Overlay */}
                  {watermark.enabled && (watermarkLogoUrl || watermark.text.trim()) ? (
                    <div
                      style={{ opacity: Math.max(0.2, watermark.opacity / 100) }}
                      className={`pointer-events-none absolute z-20 flex items-center gap-1.5 rounded-lg px-2 py-1 ${
                        watermark.text.trim() ? 'bg-black/45' : ''
                      } ${
                        watermark.position === 'top-left'
                          ? 'left-2.5 top-2.5'
                          : watermark.position === 'bottom-left'
                            ? 'left-2.5 bottom-11'
                            : watermark.position === 'bottom-right'
                              ? 'right-2.5 bottom-11'
                              : 'right-2.5 top-2.5'
                      }`}
                    >
                      {watermarkLogoUrl ? (
                        <img
                          src={watermarkLogoUrl}
                          alt=""
                          className={`h-7 w-7 object-cover ${
                            watermark.circular !== false
                              ? 'rounded-full border border-gold-bright/80'
                              : 'rounded'
                          }`}
                        />
                      ) : null}
                      {watermark.text.trim() ? (
                        <span className="text-[11px] font-bold text-gold-bright whitespace-nowrap">
                          {watermark.text}
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Live Draggable Subtitle Sample */}
                  {subtitleStyle.visible !== false ? (
                    <div
                      style={subTopStyle}
                      className="pointer-events-none absolute inset-x-0 z-25 flex justify-center px-3 text-center"
                    >
                      <span
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          dragModeRef.current = 'subtitle';
                          e.currentTarget.setPointerCapture(e.pointerId);
                        }}
                        onPointerMove={(e) => {
                          if (dragModeRef.current === 'subtitle') handlePreviewPointerMove(e.clientY);
                        }}
                        onPointerUp={(e) => {
                          if (dragModeRef.current === 'subtitle') {
                            dragModeRef.current = null;
                            try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ }
                          }
                        }}
                        onPointerCancel={() => { dragModeRef.current = null; }}
                        title="အပေါ်/အောက် လက်နဲ့ ဆွဲရွှေ့နိုင်သည်"
                        style={{
                          maxWidth: `${subtitleStyle.widthPercent ?? 96}%`,
                          color: subtitleStyle.textColor,
                          fontSize: `${Math.max(12, Math.min(24, Math.round(subtitleStyle.fontSize * 0.72)))}px`,
                          fontWeight: subtitleStyle.bold ? 700 : 500,
                          textShadow: subtitleTextShadow(subtitleStyle),
                          lineHeight: 1.4,
                        }}
                        className={`myanmar-prose pointer-events-auto inline-flex items-center gap-1 rounded-md border border-dashed border-white/40 px-2.5 py-0.5 touch-none cursor-ns-resize select-none ${subtitleBgClass(subtitleStyle.bgMode)}`}
                      >
                        <GripHorizontal className="h-3 w-3 shrink-0 text-gold-bright/80" aria-hidden="true" />
                        {subtitleStyle.karaoke ? (
                          <span className="inline-flex items-center gap-1">
                            {previewSampleTokens.map((tok, ti) => {
                              const activeIdx = karaokeDemoTick % Math.max(1, previewSampleTokens.length);
                              const isActive = ti === activeIdx;
                              const isPast = ti < activeIdx;
                              const kColor = subtitleStyle.karaokeColor || '#FFEA00';
                              return (
                                <span
                                  key={`${tok}-${ti}`}
                                  style={{
                                    color: isActive || isPast ? kColor : subtitleStyle.textColor,
                                    transform:
                                      isActive && subtitleStyle.karaokePop !== false
                                        ? 'scale(1.12)'
                                        : 'scale(1)',
                                    textShadow: isActive
                                      ? `0 0 10px ${kColor}, ${subtitleTextShadow(subtitleStyle)}`
                                      : subtitleTextShadow(subtitleStyle),
                                  }}
                                  className="inline-block transition-all duration-150"
                                >
                                  {tok}
                                </span>
                              );
                            })}
                          </span>
                        ) : (
                          <span>မြန်မာ စာတန်းထိုး နမူနာ</span>
                        )}
                      </span>
                    </div>
                  ) : null}

                  {/* TikTok / Reels / Shorts Safe-Zone Guide */}
                  <SafeZoneOverlay platform={safeZone} />

                  {/* Top overlay quick buttons */}
                  <div className="absolute right-2 top-2 z-30 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="ဖိုင်ပြောင်းမယ်"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/55 text-white hover:bg-black/80 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onCanvasChange({
                          ...canvas,
                          fit: canvas.fit === 'fill' ? 'fit' : 'fill',
                          background: canvas.fit === 'fill' ? 'blur' : canvas.background,
                        })
                      }
                      title="ဖြတ်ဖြည့် / Blur နောက်ခံ"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-black/55 text-white hover:bg-black/80 cursor-pointer"
                    >
                      <Crop className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Bottom scrub bar */}
                  {previewUrl && !isAudioOnly ? (
                    <div className="absolute inset-x-0 bottom-0 z-30 flex items-center gap-2 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-2.5 py-2 text-[11px] text-white">
                      <button
                        type="button"
                        onClick={handleTogglePreviewPlay}
                        aria-label={isPlaying ? 'ရပ်မယ်' : 'ဖွင့်မယ်'}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gold text-obsidian cursor-pointer"
                      >
                        {isPlaying ? (
                          <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        )}
                      </button>
                      <span className="font-mono tabular-nums">
                        {formatDisplayDuration(currentTime)}
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(1, durationSec)}
                        step={0.1}
                        value={Math.min(currentTime, durationSec || 1)}
                        onChange={(e) => {
                          const t = Number(e.target.value);
                          setCurrentTime(t);
                          if (previewVideoRef.current) previewVideoRef.current.currentTime = t;
                        }}
                        className="h-1 flex-1 accent-[#d9a441]"
                      />
                      <span className="font-mono tabular-nums">
                        {formatDisplayDuration(durationSec)}
                      </span>
                      <button
                        type="button"
                        onClick={cycleAspect}
                        className="rounded-md border border-white/25 bg-black/50 px-1.5 py-0.5 font-mono text-[10px] font-bold cursor-pointer"
                      >
                        {canvas.aspect === 'original' ? 'မူရင်း' : canvas.aspect}
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleFullscreen}
                        aria-label="မျက်နှာပြင်အပြည့်"
                        className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-white/20 cursor-pointer"
                      >
                        <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Safe-Zone Guide toggle strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-canvas px-2.5 py-1.5">
                  <SafeZoneSelector value={safeZone} onChange={setSafeZone} />
                  {safeZone !== 'off' ? (
                    <span className="text-[10px] font-medium text-gold-ink">
                      စာတန်း/Logo ကို ဘောင်အလယ်အတွင်းထားပါ
                    </span>
                  ) : null}
                </div>

                {/* File meta row */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-ink">{file.name}</p>
                    <p className="font-mono text-[11px] text-gold-ink tabular-nums">
                      ကြာချိန် {durationSec > 0 ? formatDisplayDuration(effectiveDuration || durationSec) : 'စစ်ဆေးနေသည်...'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="shrink-0 rounded-lg border border-line-strong bg-canvas px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:bg-surface-muted cursor-pointer"
                  >
                    ဖိုင်ပြောင်းမယ်
                  </button>
                </div>
              </div>
            )}

            {/* 5-Tab Navigation Bar */}
            <div
              role="tablist"
              aria-label="Recap Studio ကဏ္ဍများ"
              className="grid grid-cols-5 gap-1 rounded-2xl border border-line bg-surface p-1.5 shadow-[0_1px_2px_rgba(18,17,15,0.04)]"
            >
              {(
                [
                  { id: 'video', label: 'ဗီဒီယို' },
                  { id: 'audio', label: 'အသံ' },
                  { id: 'subtitle', label: 'စာတန်း' },
                  { id: 'extra', label: 'အပို' },
                  { id: 'gemini', label: 'Gemini' },
                ] as Array<{ id: StudioTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[40px] rounded-xl text-xs font-bold transition-colors cursor-pointer sm:text-sm ${
                    activeTab === tab.id
                      ? 'bg-obsidian text-gold-bright shadow-xs'
                      : 'text-ink-secondary hover:bg-canvas hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* TAB 1: ဗီဒီယို */}
            {activeTab === 'video' ? (
              <div className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
                {/* Mode Cards */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-ink">ပုံစံ</p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setStudioMode('recap')}
                      className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                        studioMode === 'recap'
                          ? 'border-gold bg-gold-tint'
                          : 'border-line-strong bg-canvas/50 hover:border-gold/60'
                      }`}
                    >
                      <p className="text-xs font-bold text-ink sm:text-sm">AI Recap</p>
                      <p className="mt-0.5 text-[11px] text-ink-secondary">
                        စကားပြောတဲ့နေရာပဲ ပြောမယ်
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStudioMode('subtitle')}
                      className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                        studioMode === 'subtitle'
                          ? 'border-gold bg-gold-tint'
                          : 'border-line-strong bg-canvas/50 hover:border-gold/60'
                      }`}
                    >
                      <p className="text-xs font-bold text-ink sm:text-sm">Subtitle Mode</p>
                      <p className="mt-0.5 text-[11px] text-ink-secondary">
                        မူရင်းအတိုင်း စာတန်းထိုး
                      </p>
                    </button>
                  </div>
                </div>

                {/* Aspect Ratio */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-ink">အချိုး</p>
                  <div className="grid grid-cols-5 gap-1.5">
                    {ASPECT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onCanvasChange({ ...canvas, aspect: opt.id })}
                        className={`min-h-[38px] rounded-xl border font-mono text-xs font-bold cursor-pointer ${
                          canvas.aspect === opt.id
                            ? 'border-gold bg-obsidian text-gold-bright'
                            : 'border-line-strong bg-canvas text-ink hover:border-gold'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Export Resolution (720p / 1080p / 2K / 4K) */}
                <div className="space-y-2 rounded-xl border border-line bg-canvas/60 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-ink">Export အရည်အသွေး (Resolution)</p>
                    <span className="font-mono text-[11px] font-semibold text-gold-bright tabular-nums">
                      {getExportEstimate(Math.max(10, (effectiveEnd || durationSec || 60) - effectiveStart), exportResolution).videoMbps} Mbps · ~{getExportEstimate(Math.max(10, (effectiveEnd || durationSec || 60) - effectiveStart), exportResolution).estMb} MB
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: '720p', label: '720p' },
                        { id: '1080p', label: '1080p' },
                        { id: '2k', label: '2K' },
                        { id: '4k', label: '4K' },
                      ] as Array<{ id: ExportResolution; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setExportResolution(opt.id)}
                        className={`min-h-[38px] rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                          exportResolution === opt.id
                            ? 'border-gold bg-gold text-obsidian'
                            : 'border-line-strong bg-surface text-ink hover:border-gold/60'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] leading-relaxed text-ink-muted">
                    720p = အမြန်ဆုံး · 1080p = TikTok/YouTube ကြည်လင် · 2K/4K = ရုပ်ထွက်အမြင့်ဆုံး (စက်အားကောင်းရန်လို)
                  </p>
                </div>

                {/* Fit mode */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-ink">ဘောင်ဖြည့်ပုံစံ</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onCanvasChange({ ...canvas, fit: 'fill' })}
                      className={`min-h-[40px] rounded-xl border text-xs font-bold cursor-pointer ${
                        canvas.fit === 'fill'
                          ? 'border-gold bg-obsidian text-gold-bright'
                          : 'border-line-strong bg-canvas text-ink'
                      }`}
                    >
                      ဖြတ်ဖြည့် (Fill)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onCanvasChange({ ...canvas, fit: 'fit', background: 'blur' })
                      }
                      className={`min-h-[40px] rounded-xl border text-xs font-bold cursor-pointer ${
                        canvas.fit === 'fit'
                          ? 'border-gold bg-obsidian text-gold-bright'
                          : 'border-line-strong bg-canvas text-ink'
                      }`}
                    >
                      Blur နောက်ခံ
                    </button>
                  </div>
                  <div className="space-y-2 rounded-xl border border-gold/30 bg-gold/5 p-3">
                    <label className="flex cursor-pointer items-center justify-between text-xs font-bold text-ink">
                      <span>Dual-Screen Split Layout (အပေါ်/အောက် 9:16)</span>
                      <input
                        type="checkbox"
                        checked={canvas.splitLayout === 'dual-top-bottom'}
                        onChange={(e) =>
                          onCanvasChange({
                            ...canvas,
                            aspect: e.target.checked ? '9:16' : canvas.aspect,
                            splitLayout: e.target.checked ? 'dual-top-bottom' : 'none',
                          })
                        }
                        className="h-4 w-4 accent-[#e6b348]"
                      />
                    </label>
                    {canvas.splitLayout === 'dual-top-bottom' ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={canvas.splitTitle || ''}
                          onChange={(e) =>
                            onCanvasChange({ ...canvas, splitTitle: e.target.value })
                          }
                          placeholder="အောက်ခြေ Title Card (ဥပမာ - ရုပ်ရှင်အကျဉ်းချုပ် အပိုင်း ၁)"
                          className="w-full rounded-lg border border-line-strong bg-canvas px-2.5 py-2 text-xs text-ink placeholder:text-ink-muted focus:border-gold focus:outline-none"
                        />
                        <label className="block space-y-1">
                          <span className="text-[11px] text-ink-secondary tabular-nums">
                            အပေါ်ပိုင်း အမြင့်: {canvas.splitRatio ?? 54}%
                          </span>
                          <input
                            type="range"
                            min={40}
                            max={70}
                            value={canvas.splitRatio ?? 54}
                            onChange={(e) =>
                              onCanvasChange({ ...canvas, splitRatio: Number(e.target.value) })
                            }
                            className="w-full accent-[#e6b348]"
                          />
                        </label>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Output Language */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-ink">Output ဘာသာ</p>
                  <div className="grid grid-cols-3 gap-2">
                    {OUTPUT_LANG_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setOutputLang(opt.id)}
                        className={`min-h-[38px] rounded-xl border text-xs font-bold cursor-pointer ${
                          outputLang === opt.id
                            ? 'border-gold bg-gold text-obsidian'
                            : 'border-line-strong bg-canvas text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Mirror + Zoom */}
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-canvas/60 px-3.5 py-2.5">
                  <span className="inline-flex items-center gap-2 text-xs font-bold text-ink">
                    <FlipHorizontal2 className="h-4 w-4 text-gold-ink" aria-hidden="true" />
                    Mirror (ဘယ်/ညာ လှန်)
                  </span>
                  <input
                    type="checkbox"
                    checked={canvas.mirror}
                    onChange={(e) => onCanvasChange({ ...canvas, mirror: e.target.checked })}
                    className="h-4 w-4 accent-[#d9a441]"
                  />
                </label>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-ink">ချဲ့ (Zoom)</span>
                    <span className="font-mono font-bold text-gold-ink tabular-nums">
                      {canvas.scalePercent}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onCanvasChange({
                          ...canvas,
                          scalePercent: Math.max(80, canvas.scalePercent - 5),
                        })
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-canvas cursor-pointer"
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <input
                      type="range"
                      min={80}
                      max={150}
                      step={1}
                      value={canvas.scalePercent}
                      onChange={(e) =>
                        onCanvasChange({ ...canvas, scalePercent: Number(e.target.value) })
                      }
                      className="flex-1 accent-[#d9a441]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onCanvasChange({
                          ...canvas,
                          scalePercent: Math.min(150, canvas.scalePercent + 5),
                        })
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-canvas cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Source Language */}
                <div className="space-y-1.5">
                  <label htmlFor="studio-src-lang" className="block text-xs font-bold text-ink">
                    မူရင်းဘာသာ
                  </label>
                  <select
                    id="studio-src-lang"
                    value={sourceLang}
                    onChange={(e) => setSourceLang(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-line-strong bg-canvas/50 px-3 text-xs font-medium text-ink focus:border-gold focus:outline-none"
                  >
                    {SOURCE_LANG_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : null}

            {/* TAB 2: အသံ */}
            {activeTab === 'audio' ? (
              <div className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
                {/* Engine selector */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-ink">စာသားထုတ် Engine</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onEngineChange('gemini')}
                      className={`rounded-xl border px-3 py-2.5 text-left cursor-pointer ${
                        engine === 'gemini'
                          ? 'border-gold bg-obsidian text-gold-bright'
                          : 'border-line-strong bg-canvas text-ink'
                      }`}
                    >
                      <p className="text-xs font-bold">Gemini AI</p>
                      <p className="mt-0.5 text-[10px] opacity-80">
                        {capabilities.geminiReady ? 'အဆင်သင့် ✓' : 'Key မချိတ်ရသေး'}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEngineChange('assemblyai')}
                      className={`rounded-xl border px-3 py-2.5 text-left cursor-pointer ${
                        engine === 'assemblyai'
                          ? 'border-gold bg-obsidian text-gold-bright'
                          : 'border-line-strong bg-canvas text-ink'
                      }`}
                    >
                      <p className="text-xs font-bold">AssemblyAI</p>
                      <p className="mt-0.5 text-[10px] opacity-80">
                        {capabilities.assemblyAiReady ? 'အဆင်သင့် ✓' : 'Key ထည့်ရန်လို'}
                      </p>
                    </button>
                  </div>
                </div>

                {/* Edge TTS Voice Picker */}
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-ink">
                    <Mic className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                    <span>အသံရွေးချယ်ရန် (Edge TTS)</span>
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {VOICE_OPTIONS.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setVoiceId(v.id)}
                        className={`rounded-xl border p-2.5 text-left cursor-pointer ${
                          voiceId === v.id
                            ? 'border-gold bg-gold-tint'
                            : 'border-line-strong bg-canvas/50'
                        }`}
                      >
                        <p className="text-xs font-bold text-ink">{v.label}</p>
                        <p className="mt-0.5 text-[10px] text-ink-muted">{v.hint}</p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Rate & Pitch */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-semibold text-ink">အမြန်နှုန်း (Rate)</span>
                      <span className="font-mono text-gold-ink tabular-nums">
                        {voiceRate >= 0 ? `+${voiceRate}%` : `${voiceRate}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-30}
                      max={30}
                      step={5}
                      value={voiceRate}
                      onChange={(e) => setVoiceRate(Number(e.target.value))}
                      className="w-full accent-[#d9a441]"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-semibold text-ink">အသံအနိမ့်အမြင့် (Pitch)</span>
                      <span className="font-mono text-gold-ink tabular-nums">
                        {voicePitch >= 0 ? `+${voicePitch}Hz` : `${voicePitch}Hz`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-20}
                      max={20}
                      step={2}
                      value={voicePitch}
                      onChange={(e) => setVoicePitch(Number(e.target.value))}
                      className="w-full accent-[#d9a441]"
                    />
                  </div>
                </div>

                {/* Original & Dub Volume */}
                <div className="grid grid-cols-1 gap-3 border-t border-line pt-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="inline-flex items-center gap-1 font-semibold text-ink">
                        <Volume2 className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                        မူရင်းအသံ
                      </span>
                      <span className="font-mono text-gold-ink tabular-nums">{originalVolume}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={originalVolume}
                      onChange={(e) => setOriginalVolume(Number(e.target.value))}
                      className="w-full accent-[#d9a441]"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-semibold text-ink">AI အသံ (Dubbing)</span>
                      <span className="font-mono text-gold-ink tabular-nums">{dubVolume}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={dubVolume}
                      onChange={(e) => setDubVolume(Number(e.target.value))}
                      className="w-full accent-[#d9a441]"
                    />
                  </div>
                </div>

                {/* A/V Sync Lock (Frame-Locked CFR + Offset + Auto-Fit Dub) */}
                <div className="space-y-2.5 border-t border-line pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-ink">A/V Sync Lock (Video နဲ့ အသံ ကွက်တိစနစ်)</p>
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400">
                      CFR Locked ✓
                    </span>
                  </div>
                  <div className="space-y-2.5 rounded-xl bg-canvas p-3 text-xs">
                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink">Audio Offset (စော/နောက် ချိန်ညှိ)</span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-gold-ink tabular-nums">
                            {audioOffsetMs > 0 ? `+${audioOffsetMs}ms` : `${audioOffsetMs}ms`}
                          </span>
                          {audioOffsetMs !== 0 ? (
                            <button
                              type="button"
                              onClick={() => setAudioOffsetMs(0)}
                              className="rounded border border-line-strong bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted hover:text-ink cursor-pointer"
                            >
                              0ms
                            </button>
                          ) : null}
                        </div>
                      </div>
                      <input
                        type="range"
                        min={-500}
                        max={500}
                        step={25}
                        value={audioOffsetMs}
                        onChange={(e) => setAudioOffsetMs(Number(e.target.value))}
                        className="w-full accent-[#d9a441]"
                      />
                      <div className="mt-0.5 flex justify-between text-[9.5px] text-ink-muted">
                        <span>← အသံ စော (-500ms)</span>
                        <span>အသံ နောက် (+500ms) →</span>
                      </div>
                    </div>
                    <label className="flex cursor-pointer items-center justify-between gap-2 border-t border-line pt-2">
                      <div>
                        <p className="font-semibold text-ink">Auto-Fit Dub (ဗီဒီယိုအရှည်နဲ့ ကွက်တိညှိ)</p>
                        <p className="text-[10px] text-ink-muted">
                          Dubbing အသံ ရှည်/တိုနေပါက 0.85x–1.25x အတွင်း အလိုအလျောက် ညှိပေးမည်
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={autoFitDub}
                        onChange={(e) => setAutoFitDub(e.target.checked)}
                        className="h-4 w-4 shrink-0 accent-[#d9a441]"
                      />
                    </label>
                  </div>
                </div>

                {/* Pro Narrator Voice Tone (FFmpeg EQ/Pitch Mastering) */}
                <div className="space-y-2 border-t border-line pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-ink">Narrator Voice Tone (FFmpeg Mastering)</p>
                    <span className="rounded bg-gold-tint px-1.5 py-0.5 text-[10px] font-bold text-gold-ink">
                      Turbo MP4
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {VOICE_TONE_PRESETS.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setVoiceTone(t.id)}
                        className={`rounded-xl border p-2 text-left cursor-pointer ${
                          voiceTone === t.id
                            ? 'border-gold bg-gold-tint'
                            : 'border-line-strong bg-canvas/50'
                        }`}
                      >
                        <p className="text-xs font-bold text-ink">{t.label}</p>
                        <p className="mt-0.5 text-[10px] text-ink-muted">{t.hint}</p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Cinema SFX Pack */}
                <div className="space-y-2.5 border-t border-line pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-ink">Cinema SFX Pack (Free · Royalty-Free)</p>
                    {sfxPreset !== 'none' ? (
                      <button
                        type="button"
                        onClick={() => setSfxPreset('none')}
                        className="text-[10px] font-semibold text-ink-muted hover:text-ink cursor-pointer"
                      >
                        ဖြုတ်မယ်
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {SFX_PRESETS.map((s) => {
                      const active = sfxPreset === s.id;
                      return (
                        <div
                          key={s.id}
                          className={`rounded-xl border p-2 ${
                            active ? 'border-gold bg-gold-tint' : 'border-line-strong bg-canvas/50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSfxPreset(active ? 'none' : s.id)}
                            className="w-full text-left cursor-pointer"
                          >
                            <p className="text-[11px] font-bold text-ink">{s.label}</p>
                            <p className="mt-0.5 text-[9.5px] leading-snug text-ink-muted">{s.hint}</p>
                          </button>
                          <div className="mt-1.5 flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => previewSfxSound(s.id, sfxVolume)}
                              className="inline-flex h-6 flex-1 items-center justify-center gap-1 rounded-md border border-line-strong bg-surface text-[10px] font-semibold text-ink hover:border-gold cursor-pointer"
                            >
                              <Play className="h-2.5 w-2.5" aria-hidden="true" />
                              နားထောင်
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerSfxDownload(s.id)}
                              title={`${s.label} .wav ဒေါင်းလုဒ်`}
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line-strong bg-surface text-ink hover:border-gold cursor-pointer"
                            >
                              <Download className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {sfxPreset !== 'none' ? (
                    <div className="grid grid-cols-2 gap-3 rounded-xl bg-canvas p-3 text-xs">
                      <label className="block space-y-1">
                        <div className="flex justify-between">
                          <span className="font-semibold text-ink">SFX အချိန် (sec)</span>
                          <span className="font-mono text-gold-ink tabular-nums">{sfxAtSec.toFixed(1)}s</span>
                        </div>
                        <input
                          type="number"
                          min={0}
                          max={Math.max(10, Math.floor(effectiveDuration || durationSec || 600))}
                          step={0.5}
                          value={sfxAtSec}
                          onChange={(e) => setSfxAtSec(Math.max(0, Number(e.target.value) || 0))}
                          className="h-8 w-full rounded-lg border border-line-strong bg-surface px-2 font-mono text-xs text-ink"
                        />
                      </label>
                      <label className="block space-y-1">
                        <div className="flex justify-between">
                          <span className="font-semibold text-ink">SFX အသံ</span>
                          <span className="font-mono text-gold-ink tabular-nums">{sfxVolume}%</span>
                        </div>
                        <input
                          type="range"
                          min={10}
                          max={100}
                          value={sfxVolume}
                          onChange={(e) => setSfxVolume(Number(e.target.value))}
                          className="mt-1.5 w-full accent-[#d9a441]"
                        />
                      </label>
                    </div>
                  ) : null}
                </div>

                {/* BGM */}
                <div className="space-y-2.5 border-t border-line pt-3">
                  <label className="flex cursor-pointer items-center justify-between text-xs font-bold text-ink">
                    <span className="inline-flex items-center gap-1.5">
                      <Music className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                      နောက်ခံတေးဂီတ (BGM)
                    </span>
                    <input
                      type="checkbox"
                      checked={bgm.enabled}
                      onChange={(e) => onBgmChange({ ...bgm, enabled: e.target.checked })}
                      className="h-4 w-4 accent-[#d9a441]"
                    />
                  </label>
                  {bgm.enabled ? (
                    <div className="space-y-2.5 rounded-xl bg-canvas p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => bgmInputRef.current?.click()}
                          className="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink cursor-pointer"
                        >
                          {bgmFile ? `🎵 ${bgmFile.name.slice(0, 22)}` : 'ကိုယ်ပိုင် BGM ရွေးမယ်'}
                        </button>
                        <label className="inline-flex items-center gap-1.5 text-xs text-ink-secondary cursor-pointer">
                          <input
                            type="checkbox"
                            checked={bgm.autoDuck}
                            onChange={(e) => onBgmChange({ ...bgm, autoDuck: e.target.checked })}
                            className="accent-[#d9a441]"
                          />
                          <span>စကားပြောချိန် တေးသံလျှော့</span>
                        </label>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span>တေးသံအတိုးအကျယ်</span>
                        <span className="font-mono font-bold text-gold-ink tabular-nums">
                          {bgm.volume}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={80}
                        value={bgm.volume}
                        onChange={(e) => onBgmChange({ ...bgm, volume: Number(e.target.value) })}
                        className="w-full accent-[#d9a441]"
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* TAB 3: စာတန်း */}
            {activeTab === 'subtitle' ? (
              <div className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
                {/* Font Size */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-ink">စာလုံးအရွယ်</span>
                    <span className="font-mono font-bold text-gold-ink tabular-nums">
                      {subtitleStyle.fontSize}px
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          fontSize: Math.max(14, subtitleStyle.fontSize - 1),
                        })
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-canvas cursor-pointer"
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <input
                      type="range"
                      min={14}
                      max={36}
                      value={subtitleStyle.fontSize}
                      onChange={(e) =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          fontSize: Number(e.target.value),
                        })
                      }
                      className="flex-1 accent-[#d9a441]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          fontSize: Math.min(36, subtitleStyle.fontSize + 1),
                        })
                      }
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-canvas cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Text Color */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-ink">စာလုံး အရောင်</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {SUB_TEXT_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => onSubtitleStyleChange({ ...subtitleStyle, textColor: hex })}
                        style={{ backgroundColor: hex }}
                        aria-label={`Color ${hex}`}
                        className={`h-8 w-8 rounded-full border-2 cursor-pointer ${
                          subtitleStyle.textColor.toUpperCase() === hex.toUpperCase()
                            ? 'border-obsidian ring-2 ring-gold'
                            : 'border-line-strong'
                        }`}
                      />
                    ))}
                    <input
                      type="color"
                      value={subtitleStyle.textColor}
                      onChange={(e) =>
                        onSubtitleStyleChange({ ...subtitleStyle, textColor: e.target.value })
                      }
                      className="h-8 w-10 cursor-pointer rounded border border-line-strong"
                    />
                  </div>
                </div>

                {/* Outline Color + Thickness */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-ink">Outline အရောင် / အထူ</span>
                    <span className="font-mono font-bold text-gold-ink tabular-nums">
                      {subtitleStyle.outlineWidth}px
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {SUB_OUTLINE_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() =>
                          onSubtitleStyleChange({ ...subtitleStyle, outlineColor: hex })
                        }
                        style={
                          hex === 'none'
                            ? undefined
                            : { backgroundColor: hex }
                        }
                        className={`h-7 w-7 rounded-full border-2 text-[9px] font-bold cursor-pointer ${
                          subtitleStyle.outlineColor === hex
                            ? 'border-gold ring-2 ring-gold/50'
                            : 'border-line-strong'
                        } ${hex === 'none' ? 'bg-canvas text-ink-muted' : ''}`}
                      >
                        {hex === 'none' ? '✕' : ''}
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={4}
                    step={0.5}
                    value={subtitleStyle.outlineWidth}
                    onChange={(e) =>
                      onSubtitleStyleChange({
                        ...subtitleStyle,
                        outlineWidth: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#d9a441]"
                  />
                </div>

                {/* Box Background & Caption Show/Hide */}
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-canvas/60 px-3 py-2 text-xs font-semibold">
                    <span>Box (နောက်ခံ)</span>
                    <input
                      type="checkbox"
                      checked={subtitleStyle.bgMode !== 'none'}
                      onChange={(e) =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          bgMode: e.target.checked ? 'semi' : 'none',
                        })
                      }
                      className="accent-[#d9a441]"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-canvas/60 px-3 py-2 text-xs font-semibold">
                    <span>စာတန်းထိုး (Caption)</span>
                    <input
                      type="checkbox"
                      checked={subtitleStyle.visible !== false}
                      onChange={(e) =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          visible: e.target.checked,
                        })
                      }
                      className="accent-[#d9a441]"
                    />
                  </label>
                  <div className="col-span-2 space-y-2.5 rounded-xl border border-gold/35 bg-gold/10 p-3">
                    <label className="flex cursor-pointer items-center justify-between text-xs font-bold text-ink">
                      <span>Karaoke စာလုံးလိုက် အရောင်တောက်</span>
                      <input
                        type="checkbox"
                        checked={Boolean(subtitleStyle.karaoke)}
                        onChange={(e) =>
                          onSubtitleStyleChange({
                            ...subtitleStyle,
                            karaoke: e.target.checked,
                          })
                        }
                        className="h-4 w-4 accent-[#e6b348]"
                      />
                    </label>
                    {subtitleStyle.karaoke ? (
                      <div className="space-y-2 pt-1 border-t border-gold/20">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-ink-secondary">
                            Highlight အရောင်
                          </span>
                          <div className="flex items-center gap-1.5">
                            {['#FFEA00', '#F4CA6E', '#22D3EE', '#4ADE80', '#FB7185', '#FFFFFF'].map(
                              (hex) => {
                                const active =
                                  (subtitleStyle.karaokeColor || '#FFEA00').toUpperCase() === hex;
                                return (
                                  <button
                                    key={hex}
                                    type="button"
                                    onClick={() =>
                                      onSubtitleStyleChange({
                                        ...subtitleStyle,
                                        karaokeColor: hex,
                                      })
                                    }
                                    style={{ backgroundColor: hex }}
                                    className={`h-6 w-6 rounded-full border-2 cursor-pointer ${
                                      active
                                        ? 'border-white ring-2 ring-gold/60 scale-110'
                                        : 'border-black/40'
                                    }`}
                                    aria-label={`Karaoke color ${hex}`}
                                  />
                                );
                              }
                            )}
                          </div>
                        </div>
                        <label className="flex cursor-pointer items-center justify-between text-[11px] font-semibold text-ink-secondary">
                          <span>Pop-in ခုန်တက် Effect (Scale Bounce)</span>
                          <input
                            type="checkbox"
                            checked={subtitleStyle.karaokePop !== false}
                            onChange={(e) =>
                              onSubtitleStyleChange({
                                ...subtitleStyle,
                                karaokePop: e.target.checked,
                              })
                            }
                            className="accent-[#e6b348]"
                          />
                        </label>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Full-width Mask Bar ("အကွက်အပြည့်") + Auto Detect */}
                <div className="space-y-2.5 rounded-xl border border-gold/40 bg-gold-tint/50 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-ink">
                      <input
                        type="checkbox"
                        checked={maskEnabled}
                        onChange={(e) => setMaskEnabled(e.target.checked)}
                        className="h-4 w-4 accent-[#d9a441]"
                      />
                      <span>အကွက်အပြည့် (မူရင်း စာတန်း ဖုံးရန်)</span>
                    </label>
                    <button
                      type="button"
                      disabled={!file || isAudioOnly || autoBlurBusy}
                      onClick={handleAutoDetectBlur}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-gold bg-obsidian px-2.5 text-[11px] font-bold text-gold-bright hover:bg-obsidian-soft disabled:opacity-45 cursor-pointer"
                    >
                      {autoBlurBusy ? (
                        <Loader2 className="h-3 w-3 animate-subtle-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{autoBlurBusy ? 'ရှာနေသည်...' : 'Auto'}</span>
                    </button>
                  </div>
                  {maskEnabled ? (
                    <div className="space-y-2.5 text-xs">
                      <div className="grid grid-cols-4 gap-1.5">
                        {([
                          { id: 'feather', label: 'Feather' },
                          { id: 'gradient-bar', label: 'Gradient' },
                          { id: 'dark-bar', label: 'Dark Bar' },
                          { id: 'blur', label: 'Blur' },
                        ] as const).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setMaskCoverStyle(opt.id)}
                            className={`min-h-[32px] rounded-lg border text-[11px] font-bold cursor-pointer ${
                              maskCoverStyle === opt.id
                                ? 'border-gold bg-gold/25 text-gold-bright'
                                : 'border-line-strong bg-canvas text-ink-muted hover:text-ink'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <div className="mb-1 flex justify-between">
                            <span>အကွက် အမြင့်</span>
                            <span className="font-mono font-bold tabular-nums">{maskHeightPct}%</span>
                          </div>
                          <input
                            type="range"
                            min={5}
                            max={28}
                            value={maskHeightPct}
                            onChange={(e) => setMaskHeightPct(Number(e.target.value))}
                            className="w-full accent-[#d9a441]"
                          />
                        </div>
                        <div>
                          <div className="mb-1 flex justify-between">
                            <span>အောက်ခြေမှ အကွာ</span>
                            <span className="font-mono font-bold tabular-nums">{maskBottomPct}%</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={55}
                            value={maskBottomPct}
                            onChange={(e) => setMaskBottomPct(Number(e.target.value))}
                            className="w-full accent-[#d9a441]"
                          />
                        </div>
                        <div className="col-span-2">
                          <div className="mb-1 flex justify-between">
                            <span>အုပ်ထားမှု အထူ (Opacity)</span>
                            <span className="font-mono font-bold tabular-nums">{maskCoverOpacity}%</span>
                          </div>
                          <input
                            type="range"
                            min={30}
                            max={95}
                            value={maskCoverOpacity}
                            onChange={(e) => setMaskCoverOpacity(Number(e.target.value))}
                            className="w-full accent-[#d9a441]"
                          />
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Position */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-ink">စာတန်း နေရာ</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'bottom', label: 'အောက်' },
                        { id: 'middle', label: 'အလယ်' },
                        { id: 'custom', label: 'ကိုယ်တိုင်' },
                      ] as Array<{ id: 'bottom' | 'middle' | 'custom'; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onSubtitleStyleChange({ ...subtitleStyle, position: opt.id })
                        }
                        className={`min-h-[38px] rounded-xl border text-xs font-bold cursor-pointer ${
                          (subtitleStyle.position || 'bottom') === opt.id
                            ? 'border-gold bg-obsidian text-gold-bright'
                            : 'border-line-strong bg-canvas text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {(subtitleStyle.position || 'bottom') === 'custom' ? (
                    <div>
                      <div className="mb-1 flex justify-between text-xs">
                        <span>အပေါ်/အောက် နေရာ</span>
                        <span className="font-mono font-bold text-gold-ink tabular-nums">
                          {subtitleStyle.customYPercent ?? 72}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={92}
                        value={subtitleStyle.customYPercent ?? 72}
                        onChange={(e) =>
                          onSubtitleStyleChange({
                            ...subtitleStyle,
                            customYPercent: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[#d9a441]"
                      />
                    </div>
                  ) : null}
                </div>

                {/* Words per cue & Width */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-semibold text-ink">တစ်ကြိမ်ပြ စာလုံးရေ</span>
                      <span className="font-mono font-bold text-gold-ink tabular-nums">
                        {subtitleStyle.maxWordsPerCue ?? 7} လုံး
                      </span>
                    </div>
                    <input
                      type="range"
                      min={3}
                      max={14}
                      value={subtitleStyle.maxWordsPerCue ?? 7}
                      onChange={(e) =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          maxWordsPerCue: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#d9a441]"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-semibold text-ink">စာတန်း အကျယ်</span>
                      <span className="font-mono font-bold text-gold-ink tabular-nums">
                        {subtitleStyle.widthPercent ?? 96}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={60}
                      max={100}
                      value={subtitleStyle.widthPercent ?? 96}
                      onChange={(e) =>
                        onSubtitleStyleChange({
                          ...subtitleStyle,
                          widthPercent: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[#d9a441]"
                    />
                  </div>
                </div>
              </div>
            ) : null}

            {/* TAB 4: အပို */}
            {activeTab === 'extra' ? (
              <div className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
                {/* Watermark Text */}
                <div className="space-y-2.5">
                  <label className="flex cursor-pointer items-center justify-between text-xs font-bold text-ink">
                    <span>Watermark စာ</span>
                    <input
                      type="checkbox"
                      checked={watermark.enabled}
                      onChange={(e) =>
                        onWatermarkChange({ ...watermark, enabled: e.target.checked })
                      }
                      className="h-4 w-4 accent-[#d9a441]"
                    />
                  </label>
                  {watermark.enabled ? (
                    <div className="space-y-2.5 rounded-xl bg-canvas p-3">
                      <input
                        type="text"
                        value={watermark.text}
                        onChange={(e) =>
                          onWatermarkChange({ ...watermark, text: e.target.value })
                        }
                        placeholder="@yourchannel"
                        className="min-h-[40px] w-full rounded-lg border border-line-strong bg-surface px-3 text-xs"
                      />
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'static', label: 'ငြိမ်နေမယ်' },
                            { id: 'bounce-corners', label: 'ထောင့် ၄ ခု' },
                            { id: 'wander', label: 'လျှောက်သွား' },
                          ] as Array<{ id: WatermarkMotionMode; label: string }>
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              onWatermarkChange({ ...watermark, motionMode: m.id })
                            }
                            className={`min-h-[34px] rounded-lg border text-[11px] font-semibold cursor-pointer ${
                              (watermark.motionMode || 'static') === m.id
                                ? 'border-gold bg-obsidian text-gold-bright'
                                : 'border-line-strong bg-surface text-ink'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-xs">
                          <span>ထင်ရှားမှု (Opacity)</span>
                          <span className="font-mono font-bold tabular-nums">
                            {watermark.opacity}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={20}
                          max={100}
                          value={watermark.opacity}
                          onChange={(e) =>
                            onWatermarkChange({ ...watermark, opacity: Number(e.target.value) })
                          }
                          className="w-full accent-[#d9a441]"
                        />
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Circular Logo */}
                <div className="space-y-2.5 border-t border-line pt-3">
                  <label className="flex cursor-pointer items-center justify-between text-xs font-bold text-ink">
                    <span>Logo (အဝိုင်း)</span>
                    <input
                      type="checkbox"
                      checked={watermark.circular !== false}
                      onChange={(e) =>
                        onWatermarkChange({ ...watermark, circular: e.target.checked })
                      }
                      className="h-4 w-4 accent-[#d9a441]"
                    />
                  </label>
                  <div className="flex items-center gap-3">
                    {watermarkLogoUrl ? (
                      <img
                        src={watermarkLogoUrl}
                        alt=""
                        className={`h-11 w-11 object-cover border border-gold ${
                          watermark.circular !== false ? 'rounded-full' : 'rounded-lg'
                        }`}
                      />
                    ) : null}
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="min-h-[38px] rounded-xl border border-line-strong bg-canvas px-3.5 text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer"
                    >
                      {watermarkLogoUrl ? 'Logo ပြောင်းမယ်' : 'Logo ပုံ တင်မယ်'}
                    </button>
                    {watermarkLogoUrl ? (
                      <button
                        type="button"
                        onClick={() => onWatermarkLogoSelect(null)}
                        className="text-xs font-semibold text-rose-400 cursor-pointer"
                      >
                        ဖြုတ်မယ်
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Caption + Hashtag AI */}
                <div className="space-y-2.5 border-t border-line pt-3">
                  <label className="flex cursor-pointer items-center justify-between text-xs font-bold text-ink">
                    <span className="inline-flex items-center gap-1.5">
                      <Hash className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                      Caption + Hashtag AI ရေး
                    </span>
                    <input
                      type="checkbox"
                      checked={aiCaptionEnabled}
                      onChange={(e) => setAiCaptionEnabled(e.target.checked)}
                      className="h-4 w-4 accent-[#d9a441]"
                    />
                  </label>
                  {aiCaptionEnabled ? (
                    <div className="space-y-2 rounded-xl bg-canvas p-3">
                      <input
                        type="text"
                        value={hashtagKeyword}
                        onChange={(e) => setHashtagKeyword(e.target.value)}
                        placeholder="Hashtag အဓိက စကားလုံး (ရွေးချယ်နိုင်)"
                        className="min-h-[40px] w-full rounded-lg border border-line-strong bg-surface px-3 text-xs"
                      />
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-secondary">
                        <input
                          type="checkbox"
                          checked={includeFyp}
                          onChange={(e) => setIncludeFyp(e.target.checked)}
                          className="accent-[#d9a441]"
                        />
                        <span>#fyp ထည့်မယ်</span>
                      </label>
                    </div>
                  ) : null}
                </div>

                {/* Advanced Copyright Shield Pro & Risk Meter */}
                <CopyrightShieldPanel
                  value={copyrightFx}
                  onChange={setCopyrightFx}
                  durationSec={Math.max(10, (effectiveEnd || durationSec || 60) - effectiveStart)}
                  originalVolume={originalVolume}
                  hasDubAudio={Boolean(dubAudioUrl)}
                  hasBgm={Boolean(bgm.enabled)}
                  hasWatermark={Boolean(watermark.enabled)}
                  hasSubtitles={subtitleStyle.visible !== false && rechunkedCues.length > 0}
                  speed={1}
                />
              </div>
            ) : null}

            {/* TAB 5: Gemini Manual */}
            {activeTab === 'gemini' ? (
              <div className="space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-gold/40 bg-gold-tint/70 px-3.5 py-3">
                  <div>
                    <p className="text-sm font-bold text-ink">
                      Manual Gemini ဘာသာပြန်သုံးမယ်
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-secondary">
                      စာသားထုတ်ပြီး Gemini App/Web ထဲ ကိုယ်တိုင် paste ပြန်ထည့်မယ်
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={manualGeminiEnabled}
                    onChange={(e) => setManualGeminiEnabled(e.target.checked)}
                    className="h-5 w-5 accent-[#d9a441]"
                  />
                </label>

                <ol className="space-y-2.5 rounded-xl bg-canvas p-4 text-xs leading-relaxed text-ink-secondary">
                  <li>
                    <strong className="text-ink">၁။</strong> အောက်က <strong>စတင်ထုတ်ယူမည်</strong> ကို နှိပ်ပါ — ရွေးထားသော Engine ({engine === 'assemblyai' ? 'AssemblyAI' : 'Gemini'}) ဖြင့် Timestamped စာကြောင်းများ ထုတ်ပေးပါမည်။
                  </li>
                  <li>
                    <strong className="text-ink">၂။</strong> <strong>Copy ပြီး Gemini ဖွင့်မည်</strong> ကိုနှိပ်ပြီး Gemini ထဲတွင် ဘာသာပြန်ခိုင်းပါ။
                  </li>
                  <li>
                    <strong className="text-ink">၃။</strong> ရလာသော JSON (သို့) စာကြောင်းများကို ပြန် paste လုပ်ပြီး <strong>ဆက်လုပ်မည်</strong> နှိပ်ပါက အသံ + Thumbnail + Caption + SRT အလိုအလျောက် ဆက်ထုတ်ပေးပါမည်။
                  </li>
                </ol>
              </div>
            ) : null}
          </div>

          {/* Sticky bottom action bar */}
          <div className="sticky bottom-0 z-30 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur-md sm:px-6">
            <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] text-ink-muted">ကြာချိန်</p>
                <p className="font-mono text-sm font-bold text-ink tabular-nums">
                  {durationSec > 0 ? formatDisplayDuration(effectiveDuration || durationSec) : '00:00'}
                </p>
              </div>
              <button
                type="button"
                disabled={!file}
                onClick={handleStart}
                className="inline-flex min-h-[48px] flex-1 max-w-[260px] items-center justify-center gap-2 rounded-xl bg-gold px-5 text-sm font-bold text-obsidian shadow-sm hover:bg-gold-bright disabled:opacity-45 cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>စတင်ထုတ်ယူမည်</span>
              </button>
            </div>
          </div>
        </>
      ) : null}

      {/* =================================================================== */}
      {/* PHASE 2: MANUAL GEMINI PASTE-BACK                                   */}
      {/* =================================================================== */}
      {phase === 'manual-gemini' ? (
        <div className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 py-5 pb-14 sm:px-6">
          <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="text-base font-bold text-ink">
                Transcript ရပါပြီ — Gemini ဖြင့် ဘာသာပြန်ပါ
              </h3>
              <p className="mt-1 text-xs text-ink-secondary">
                အောက်က စာကြောင်း ({transcriptLines.length} ကြောင်း) ကို Copy ယူပြီး Gemini ထဲတွင် ဘာသာပြန်ခိုင်းပါ။
              </p>
            </div>

            <div className="max-h-52 overflow-y-auto rounded-xl border border-line bg-canvas p-3 font-mono text-[11px] leading-relaxed text-ink">
              {transcriptLines.map((l) => (
                <div key={l.id} className="py-0.5">
                  <span className="text-gold-ink font-bold">{l.id}</span> | {l.timeLabel} | {l.text}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyPromptAndOpenGemini}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-obsidian px-4 text-xs font-bold text-gold-bright hover:bg-obsidian-soft cursor-pointer sm:text-sm"
              >
                {promptCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{promptCopied ? 'Prompt Copy ပြီးပါပြီ ✓' : 'Copy ပြီး Gemini ဖွင့်မည်'}</span>
              </button>
              <a
                href="https://gemini.google.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-gold bg-gold-tint px-4 text-xs font-bold text-gold-ink hover:bg-gold/25"
              >
                <span>Gemini ဖွင့်</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label htmlFor="manual-gemini-paste" className="font-bold text-ink">
                  ဘာသာပြန်ချက်ကို paste လုပ်ပါ...
                </label>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                    parsedManual.isValid && parsedManual.matchedCount > 0
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-canvas text-ink-muted border border-line'
                  }`}
                >
                  {parsedManual.matchedCount}/{transcriptLines.length} စာကြောင်း
                  {parsedManual.isValid && parsedManual.matchedCount > 0 ? ' ✓' : ''}
                </span>
              </div>
              <textarea
                id="manual-gemini-paste"
                rows={7}
                value={manualPasteText}
                onChange={(e) => setManualPasteText(e.target.value)}
                placeholder='{"lines":[{"id":1,"text":"..."}],"title":"...","caption":"...","hashtags":["#..."]}'
                className="w-full rounded-xl border border-line-strong bg-canvas/50 p-3 font-mono text-xs text-ink focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30"
              />
              {parsedManual.isValid && parsedManual.matchedCount > 0 ? (
                <p className="text-xs font-bold text-emerald-400">
                  ✓ စစ်ဆေးမှု အောင်မြင်ပါပြီ — စတင်နိုင်ပါပြီ
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleCancel}
                className="min-h-[46px] rounded-xl border border-line-strong bg-canvas text-sm font-bold text-ink hover:bg-surface-muted cursor-pointer"
              >
                ရပ်မည်
              </button>
              <button
                type="button"
                disabled={parsedManual.matchedCount === 0}
                onClick={handleContinueFromManualGemini}
                className="min-h-[46px] rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-45 cursor-pointer"
              >
                ဆက်လုပ်မည်
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* =================================================================== */}
      {/* PHASE 3: 6-STEP PROGRESS SCREEN                                     */}
      {/* =================================================================== */}
      {phase === 'processing' ? (
        <div className="mx-auto w-full max-w-xl flex-1 space-y-4 px-4 py-6 sm:px-6">
          {/* Dark Hero Card with Circular SVG Ring */}
          <div className="flex items-center gap-5 rounded-3xl bg-obsidian p-5 text-stone-100 shadow-lg sm:p-6">
            <div className="relative h-24 w-24 shrink-0">
              <svg viewBox="0 0 112 112" className="h-full w-full -rotate-90">
                <circle
                  cx="56"
                  cy="56"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.12)"
                  strokeWidth="9"
                />
                <circle
                  cx="56"
                  cy="56"
                  r={ringRadius}
                  fill="none"
                  stroke="#e5b75a"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-all duration-300"
                />
              </svg>
              <span className="absolute inset-0 flex items-center justify-center font-mono text-lg font-bold text-gold-bright tabular-nums">
                {progressPct}%
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-bold text-white sm:text-lg">
                Video လုပ်နေပါသည်...
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-stone-300">{stageLabel}</p>
              <p className="mt-2 font-mono text-[11px] font-semibold text-gold-bright">
                ကျန်ချိန် · {etaText}
              </p>
            </div>
          </div>

          {/* 6-step Dots Card */}
          <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-ink">
                {stepIdx === 3 && ttsTotal > 0
                  ? `အသံသွင်းခြင်း · ${ttsDone}/${ttsTotal}`
                  : STUDIO_STEPS[stepIdx] || stageLabel}
              </span>
              <span className="font-mono font-bold text-gold-ink tabular-nums">
                {stepIdx + 1} / 6
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-canvas">
              <div
                style={{ width: `${Math.max(4, progressPct)}%` }}
                className="h-full rounded-full bg-gold transition-all duration-300"
              />
            </div>
            <div className="grid grid-cols-6 gap-1.5 pt-1">
              {STUDIO_STEPS.map((label, i) => (
                <div
                  key={label}
                  className={`h-1.5 rounded-full ${
                    i < stepIdx ? 'bg-gold' : i === stepIdx ? 'bg-obsidian' : 'bg-line'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Yellow On-Device Notice Banner */}
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-950">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              ဒီစာမျက်နှာကို မပိတ်ပါနဲ့။ တခြား app ကို မပြောင်းပါနဲ့။ — ဗီဒီယိုကို သင့်ဖုန်း/စက်ပေါ်မှာပဲ ထုတ်နေတာမို့ server ကို upload မလုပ်ပါဘူး။
            </span>
          </div>

          <button
            type="button"
            onClick={handleCancel}
            className="min-h-[46px] w-full rounded-2xl border border-rose-500/40 bg-surface text-sm font-bold text-rose-300 hover:bg-rose-500/15 cursor-pointer"
          >
            ရပ်မည်
          </button>

          {/* Info Card */}
          <div className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-surface p-4 text-xs">
            <div className="min-w-0">
              <p className="text-[11px] text-ink-muted">ဖိုင်</p>
              <p className="truncate font-bold text-ink">{file?.name || '-'}</p>
            </div>
            <div>
              <p className="text-[11px] text-ink-muted">အရှည်</p>
              <p className="font-mono font-bold text-ink tabular-nums">
                {formatDisplayDuration(effectiveDuration || durationSec)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-ink-muted">ဘာသာ</p>
              <p className="font-bold text-ink">
                {OUTPUT_LANG_OPTIONS.find((o) => o.id === outputLang)?.label || 'မြန်မာ'}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* =================================================================== */}
      {/* PHASE 4: RESULT SCREEN (THUMBNAIL AI + CAPTION AI + HASHTAGS)       */}
      {/* =================================================================== */}
      {phase === 'result' && recapResult ? (
        <div className="mx-auto w-full max-w-2xl flex-1 space-y-4 px-4 py-4 pb-14 sm:px-6 sm:py-5">
          {/* Action bar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPhase('configure')}
              className="min-h-[40px] rounded-xl border border-line-strong bg-surface px-3.5 text-xs font-bold text-ink hover:bg-surface-muted cursor-pointer"
            >
              ပြန်ပြင်မည်
            </button>
            <button
              type="button"
              onClick={handleResetNewVideo}
              className="min-h-[40px] rounded-xl border border-line-strong bg-surface px-3.5 text-xs font-bold text-ink hover:bg-surface-muted cursor-pointer"
            >
              Video အသစ်
            </button>
            <button
              type="button"
              onClick={() =>
                triggerSrtDownload(
                  buildSrtContent(rechunkedCues.length > 0 ? rechunkedCues : recapResult.srtCues),
                  recapResult.title
                )
              }
              className="ml-auto inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-obsidian px-3.5 text-xs font-bold text-gold-bright hover:bg-obsidian-soft cursor-pointer"
            >
              <Subtitles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>SRT ↓</span>
            </button>
            <button
              type="button"
              onClick={() =>
                triggerAssDownload(
                  rechunkedCues.length > 0 ? rechunkedCues : recapResult.srtCues,
                  recapResult.title,
                  subtitleStyle
                )
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-gold bg-gold-tint px-3 text-xs font-bold text-gold-ink cursor-pointer"
            >
              <span>ASS</span>
            </button>
          </div>

          {/* Export Video Card (real on-device burn-in) */}
          <div className="rounded-2xl border border-line bg-surface p-4 space-y-3">
            {exportedVideoUrl ? (
              <div className="space-y-2.5">
                <video
                  src={exportedVideoUrl}
                  controls
                  playsInline
                  className="max-h-72 w-full rounded-xl bg-obsidian"
                />
                {/* Quick Blur & Subtitle toggles directly under exported video */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isExportingVideo}
                    onClick={() => {
                      const next = !maskEnabled;
                      setMaskEnabled(next);
                      setResultNeedsReexport(true);
                    }}
                    className={`min-h-[38px] rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      maskEnabled
                        ? 'border-gold bg-gold/25 text-gold-bright'
                        : 'border-line-strong bg-canvas text-ink-muted hover:text-ink'
                    }`}
                  >
                    Blur {maskEnabled ? 'ON ✓' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    disabled={isExportingVideo}
                    onClick={() => {
                      const next = subtitleStyle.visible === false;
                      onSubtitleStyleChange({ ...subtitleStyle, visible: next });
                      setResultNeedsReexport(true);
                    }}
                    className={`min-h-[38px] rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      subtitleStyle.visible !== false
                        ? 'border-gold bg-gold/25 text-gold-bright'
                        : 'border-line-strong bg-canvas text-ink-muted hover:text-ink'
                    }`}
                  >
                    စာတန်း {subtitleStyle.visible !== false ? 'ON ✓' : 'OFF'}
                  </button>
                </div>
                {resultNeedsReexport && !isExportingVideo ? (
                  <button
                    type="button"
                    onClick={() => void handleExportBurned()}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-gold bg-obsidian text-xs font-bold text-gold-bright hover:bg-obsidian-soft cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>အသစ်ပြန်ထုတ်မယ် ({exportResolution})</span>
                  </button>
                ) : null}
                {isExportingVideo ? (
                  <div className="space-y-1.5 rounded-xl border border-gold/30 bg-canvas p-2.5 text-xs">
                    <div className="flex justify-between font-semibold text-gold-bright">
                      <span className="truncate">{exportVideoMsg}</span>
                      <span className="font-mono tabular-nums">{exportVideoPct}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-surface">
                      <div style={{ width: `${Math.max(4, exportVideoPct)}%` }} className="h-full rounded-full bg-gold transition-all" />
                    </div>
                  </div>
                ) : null}
                <a
                  href={exportedVideoUrl}
                  download={`${recapResult.title || 'mini-recap'}-${exportResolution}.${exportedExt}`}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Video ဒေါင်းမယ် ({exportResolution} · .{exportedExt})</span>
                </a>
              </div>
            ) : (
              <div className="space-y-2.5">
                {dubAudioUrl ? (
                  <div className="rounded-xl bg-canvas p-2.5">
                    <p className="mb-1 text-[11px] font-bold text-gold-ink">
                      AI အသံထုတ်ပြီး ({VOICE_OPTIONS.find((v) => v.id === voiceId)?.label})
                    </p>
                    <audio src={dubAudioUrl} controls className="h-9 w-full" />
                  </div>
                ) : null}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={isExportingVideo || !capabilities.ffmpegReady}
                    onClick={() => setExportEngine('ffmpeg')}
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border px-1.5 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-45 ${
                      exportEngine === 'ffmpeg' && capabilities.ffmpegReady
                        ? 'border-gold bg-gold/20 text-gold-bright'
                        : 'border-line-strong bg-canvas text-ink-muted hover:border-gold/50'
                    }`}
                  >
                    <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Turbo</span>
                  </button>
                  <button
                    type="button"
                    disabled={isExportingVideo || !hwSupported}
                    onClick={() => setExportEngine('hardware')}
                    title={hwSupported ? 'On-device WebCodecs MP4 (No Server Upload)' : 'Browser မထောက်ပံ့ပါ'}
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border px-1.5 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-45 ${
                      exportEngine === 'hardware' && hwSupported
                        ? 'border-gold bg-gold/20 text-gold-bright'
                        : 'border-line-strong bg-canvas text-ink-muted hover:border-gold/50'
                    }`}
                  >
                    <Cpu className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Hardware</span>
                  </button>
                  <button
                    type="button"
                    disabled={isExportingVideo}
                    onClick={() => setExportEngine('browser')}
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border px-1.5 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-45 ${
                      exportEngine === 'browser' || (!capabilities.ffmpegReady && !hwSupported)
                        ? 'border-gold bg-gold/20 text-gold-bright'
                        : 'border-line-strong bg-canvas text-ink-muted hover:border-gold/50'
                    }`}
                  >
                    <Film className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Browser</span>
                  </button>
                </div>
                {exportEngine === 'hardware' && hwSupported ? (
                  <p className="text-center text-[10.5px] text-emerald-300/90">
                    ဖုန်း/PC Hardware ဖြင့် Server Upload မလိုဘဲ MP4 ထုတ်ပေးပါမည်။
                  </p>
                ) : exportEngine === 'ffmpeg' && turboFfmpegBlockedReason ? (
                  <p className="text-center text-[11px] text-amber-300/90">
                    {turboFfmpegBlockedReason}
                  </p>
                ) : null}
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: '720p', label: '720p' },
                      { id: '1080p', label: '1080p' },
                      { id: '2k', label: '2K' },
                      { id: '4k', label: '4K' },
                    ] as Array<{ id: ExportResolution; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={isExportingVideo}
                      onClick={() => setExportResolution(opt.id)}
                      className={`min-h-[36px] rounded-lg border text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                        exportResolution === opt.id
                          ? 'border-gold bg-gold text-obsidian'
                          : 'border-line-strong bg-canvas text-ink hover:border-gold/60'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-center font-mono text-[11px] text-ink-muted tabular-nums">
                  {getExportEstimate(Math.max(10, (effectiveEnd || durationSec || 60) - effectiveStart), exportResolution).label} · {getExportEstimate(Math.max(10, (effectiveEnd || durationSec || 60) - effectiveStart), exportResolution).videoMbps} Mbps · ~{getExportEstimate(Math.max(10, (effectiveEnd || durationSec || 60) - effectiveStart), exportResolution).estMb} MB · A/V Sync Locked
                </p>
                {isExportingVideo ? (
                  <div className="space-y-2 rounded-xl border border-gold/30 bg-canvas p-3">
                    <div className="flex items-center justify-between gap-2 text-xs font-semibold text-gold-bright">
                      <span className="truncate">{exportVideoMsg || `${exportResolution.toUpperCase()} Video ထုတ်နေသည်...`}</span>
                      <span className="font-mono tabular-nums">{exportVideoPct}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
                      <div
                        className="h-full rounded-full bg-gold transition-all duration-300"
                        style={{ width: `${Math.max(4, exportVideoPct)}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="min-h-[36px] w-full rounded-lg border border-rose-500/40 bg-rose-950/40 text-xs font-bold text-rose-200 hover:bg-rose-950/60 cursor-pointer"
                    >
                      ရပ်မယ်
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!file}
                    onClick={() => void handleExportBurned()}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-50 cursor-pointer"
                  >
                    {willUseHardware ? (
                      <Cpu className="h-4 w-4" aria-hidden="true" />
                    ) : willUseTurboFfmpeg ? (
                      <Zap className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Film className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>
                      {willUseHardware
                        ? `Hardware MP4 ထုတ်မယ် (${exportResolution})`
                        : willUseTurboFfmpeg
                          ? `Turbo MP4 ထုတ်မယ် (${exportResolution})`
                          : `စာတန်း + အသံပါ Video ထုတ်မယ် (${exportResolution})`}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Thumbnail AI (3 Ratios: Facebook 9:16, TikTok 3:4, YouTube 16:9) */}
          <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-gold-ink" aria-hidden="true" />
                <h3 className="text-sm font-bold text-ink">Thumbnail AI</h3>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsEditingHook((v) => !v)}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-line-strong bg-canvas px-2.5 text-[11px] font-bold text-ink cursor-pointer"
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                  <span>ပြင်မည်</span>
                </button>
                <button
                  type="button"
                  disabled={isRegenSocial}
                  onClick={handleRegenerateSocial}
                  title="ပြန်ဖန်တီးမယ်"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-canvas text-ink cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isRegenSocial ? 'animate-subtle-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  disabled={!thumbDataUrls[selectedThumbRatio]}
                  onClick={() =>
                    triggerDataUrlDownload(
                      thumbDataUrls[selectedThumbRatio],
                      `mini-recap-thumb-${selectedThumbRatio.replace(':', 'x')}.png`
                    )
                  }
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-gold px-3 text-[11px] font-bold text-obsidian cursor-pointer disabled:opacity-40"
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  <span>ဒေါင်း</span>
                </button>
              </div>
            </div>

            {isEditingHook ? (
              <input
                type="text"
                value={thumbnailHook}
                onChange={(e) => setThumbnailHook(e.target.value)}
                placeholder="Thumbnail ခေါင်းစဉ် ရိုက်ထည့်ပါ..."
                className="min-h-[40px] w-full rounded-xl border border-gold bg-canvas px-3 text-xs font-semibold text-ink focus:outline-none"
              />
            ) : null}

            <div className="grid grid-cols-3 gap-2.5 items-end">
              {THUMBNAIL_SPECS.map((spec) => {
                const selected = selectedThumbRatio === spec.ratio;
                return (
                  <button
                    key={spec.ratio}
                    type="button"
                    onClick={() => setSelectedThumbRatio(spec.ratio)}
                    className={`group flex flex-col gap-1.5 rounded-xl border p-1.5 text-left transition-all cursor-pointer ${
                      selected
                        ? 'border-gold bg-gold-tint ring-2 ring-gold/40'
                        : 'border-line bg-canvas hover:border-gold/60'
                    }`}
                  >
                    <div className="relative w-full overflow-hidden rounded-lg bg-obsidian">
                      {thumbDataUrls[spec.ratio] ? (
                        <img
                          src={thumbDataUrls[spec.ratio]}
                          alt={spec.label}
                          className="w-full h-auto block"
                        />
                      ) : (
                        <div className="flex aspect-[3/4] items-center justify-center">
                          <Loader2 className="h-4 w-4 animate-subtle-spin text-gold-bright" />
                        </div>
                      )}
                      {selected ? (
                        <span className="absolute right-1.5 top-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-gold text-obsidian shadow">
                          <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                        </span>
                      ) : null}
                    </div>
                    <span className="text-center text-[10px] font-bold text-ink leading-tight">
                      {spec.label}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-ink-muted">
              Platform ၃ ခုအတွက် ratio အလိုက် thumbnail ထုတ်ပေးတယ် · ပြင်ပြီး ဒေါင်းပါ
            </p>
          </div>

          {/* Caption AI */}
          <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-gold-ink" aria-hidden="true" />
                <h3 className="text-sm font-bold text-ink">Caption AI</h3>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isRegenSocial}
                  onClick={handleRegenerateSocial}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-canvas cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isRegenSocial ? 'animate-subtle-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy(captionText, 'caption')}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-obsidian px-3 text-[11px] font-bold text-gold-bright cursor-pointer"
                >
                  {copiedId === 'caption' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedId === 'caption' ? 'Copy ပြီး' : 'Copy'}</span>
                </button>
              </div>
            </div>
            <textarea
              rows={3}
              value={captionText}
              onChange={(e) => setCaptionText(e.target.value)}
              placeholder="Caption AI ထုတ်ထားသည့် စာသား ဤနေရာတွင် ပေါ်ပါမည်..."
              className="w-full rounded-xl border border-line bg-canvas/60 p-3 text-xs leading-relaxed text-ink focus:border-gold focus:outline-none"
            />
          </div>

          {/* Interactive Hashtags */}
          <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Hash className="h-4 w-4 text-gold-ink" aria-hidden="true" />
                <h3 className="text-sm font-bold text-ink">Hashtags</h3>
                <span className="text-[11px] font-semibold text-gold-ink tabular-nums">
                  {activeHashtags.length} ခု ရွေးထား
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(activeHashtags.join(' '), 'tags')}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-obsidian px-3 text-[11px] font-bold text-gold-bright cursor-pointer"
              >
                {copiedId === 'tags' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copiedId === 'tags' ? 'Copy ပြီး' : 'Copy'}</span>
              </button>
            </div>
            {activeHashtags.length > 0 ? (
              <p className="text-xs font-bold leading-relaxed text-ink">
                {activeHashtags.join(' ')}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-1.5">
              {allHashtags.map((tag) => {
                const active = activeHashtags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => handleToggleHashtag(tag)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-gold bg-gold-tint text-gold-ink'
                        : 'border-line bg-canvas text-ink-muted line-through opacity-60'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-ink-muted">
              မလိုတဲ့ hashtag ကို နှိပ်ပြီး ဖြုတ်ပါ
            </p>
          </div>

          {/* Copy Everything button */}
          <button
            type="button"
            onClick={() =>
              handleCopy(
                `${captionText.trim()}\n\n${activeHashtags.join(' ')}`.trim(),
                'all'
              )
            }
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
          >
            {copiedId === 'all' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            <span>{copiedId === 'all' ? 'အကုန် Copy ကူးပြီးပါပြီ ✓' : 'အကုန် Copy'}</span>
          </button>
        </div>
      ) : null}

      {/* Job History Modal (persisted locally across refreshes) */}
      {historyOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Job History"
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setHistoryOpen(false)}
        >
          <div
            className="animate-fade-in-up flex max-h-[82svh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-gold/35 bg-surface text-ink shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3.5">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-gold-bright" aria-hidden="true" />
                <h3 className="text-sm font-bold text-ink">
                  Job History ({jobHistory.length})
                </h3>
              </div>
              <div className="flex items-center gap-1.5">
                {jobHistory.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setJobHistory(clearJobHistory())}
                    className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                  >
                    အကုန်ဖျက်
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  aria-label="ပိတ်မယ်"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface-muted cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto p-4">
              {jobHistory.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line-strong bg-canvas/50 px-4 py-8 text-center text-xs text-ink-muted">
                  မှတ်တမ်း မရှိသေးပါ — Recap တစ်ခု ထုတ်ပြီးတာနဲ့ Page ပိတ်သွားလည်း ဒီမှာ အလိုအလျောက် သိမ်းထားပေးပါမယ်။
                </div>
              ) : (
                jobHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 rounded-xl border border-line bg-canvas p-2.5"
                  >
                    {item.thumbnailPreview ? (
                      <img
                        src={item.thumbnailPreview}
                        alt=""
                        className="h-14 w-12 shrink-0 rounded-lg object-cover border border-white/10"
                      />
                    ) : (
                      <div className="flex h-14 w-12 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-obsidian text-gold-bright">
                        <Film className="h-5 w-5" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-ink">{item.title}</p>
                      <p className="truncate text-[10.5px] text-ink-muted">
                        {item.fileName} · {formatDisplayDuration(item.durationSec)} · {formatHistoryDate(item.createdAt)}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleRestoreHistoryItem(item)}
                          className="rounded-md bg-gold px-2.5 py-1 text-[10.5px] font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
                        >
                          ပြန်ဖွင့်မယ်
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            triggerSrtDownload(
                              buildSrtContent(item.result.srtCues),
                              item.title
                            )
                          }
                          className="rounded-md border border-line-strong bg-surface px-2 py-1 text-[10.5px] font-semibold text-ink hover:border-gold cursor-pointer"
                        >
                          SRT ↓
                        </button>
                        <button
                          type="button"
                          aria-label="ဖျက်မယ်"
                          onClick={() => setJobHistory(deleteJobHistoryItem(item.id))}
                          className="ml-auto inline-flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Channel Preset Templates Modal */}
      {presetsOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Channel Preset Templates"
          onClick={() => setPresetsOpen(false)}
        >
          <div
            className="flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gold/35 bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div>
                <h3 className="text-sm font-bold text-gold-bright">
                  Channel Preset Templates
                </h3>
                <p className="text-[11px] text-ink-muted">
                  Logo, စာတန်း, Karaoke, Blur နှင့် အသံချိန်ညှိမှုကို တစ်ချက်တည်းပြောင်းသုံးမည်
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPresetsOpen(false)}
                className="rounded-lg p-1.5 text-ink-muted hover:text-ink cursor-pointer"
                aria-label="ပိတ်မယ်"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="border-b border-line bg-canvas/60 px-4 py-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveChannelPreset();
                  }}
                  placeholder="လက်ရှိ Setting ကို နာမည်ပေးသိမ်းမယ်..."
                  maxLength={32}
                  className="min-h-[38px] flex-1 rounded-xl border border-line-strong bg-surface px-3 text-xs text-ink focus:border-gold focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!newPresetName.trim()}
                  onClick={handleSaveChannelPreset}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl bg-gold px-3 text-xs font-bold text-obsidian hover:bg-gold-bright disabled:opacity-40 cursor-pointer"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>သိမ်းမယ်</span>
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto p-4">
              {channelPresets.map((preset) => {
                const isActive = activePresetId === preset.id;
                return (
                  <div
                    key={preset.id}
                    className={`flex items-center gap-3 rounded-xl border p-3 transition-colors ${
                      isActive
                        ? 'border-gold bg-gold-tint/70'
                        : 'border-line bg-canvas/60 hover:border-gold/50'
                    }`}
                  >
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 text-xs font-bold"
                      style={{
                        backgroundColor: '#13161e',
                        color: preset.subtitleStyle.karaoke
                          ? preset.subtitleStyle.karaokeColor || '#FFEA00'
                          : preset.subtitleStyle.textColor || '#F4CA6E',
                      }}
                    >
                      Aa
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-xs font-bold text-ink">{preset.name}</p>
                        {preset.isBuiltIn ? (
                          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold text-ink-muted">
                            Built-in
                          </span>
                        ) : null}
                      </div>
                      <p className="truncate text-[10.5px] text-ink-muted">{preset.tagline}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleApplyChannelPreset(preset)}
                        className="rounded-lg bg-gold px-2.5 py-1.5 text-[11px] font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
                      >
                        သုံးမယ်
                      </button>
                      {!preset.isBuiltIn ? (
                        <button
                          type="button"
                          aria-label="Preset ဖျက်မယ်"
                          onClick={() => {
                            setChannelPresets(deleteCustomChannelPreset(preset.id));
                            if (activePresetId === preset.id) setActivePresetId('');
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-muted hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
