import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Download,
  Flame,
  FlipHorizontal2,
  FolderOpen,
  Gauge,
  LayoutTemplate,
  Link2,
  Loader2,
  Mic,
  Palette,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  Square,
  Subtitles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  buildSplitParts,
  detectPeakClips,
  extractPartWavBlob,
} from '../lib/audio';
import {
  buildSrtContent,
  formatDisplayDuration,
  subtitleBgClass,
  subtitleTextShadow,
  triggerAssDownload,
  triggerSrtDownload,
} from '../lib/srt';
import { SubtitleStylePanel } from './SubtitleStylePanel';
import { RecapToRecapWizard, watermarkCornerClass } from './RecapToRecapWizard';
import type { RecapToRecapRunOptions } from './RecapToRecapWizard';
import { ManualAiSection } from './ManualAiSection';
import { VoiceLinesView } from './VoiceLinesView';
import { PartVideoEditor } from './PartVideoEditor';
import { AutoMergePartsCard } from './AutoMergePartsCard';
import {
  buildProjectDraftBackup,
  parseProjectDraftBackup,
  triggerDraftBackupDownload,
} from '../lib/projectBackup';
import type { ProjectDraftBackup } from '../lib/projectBackup';
import {
  detectLinkPlatformLabel,
  downloadVideoFromLink,
} from '../lib/linkDownloader';
import type { LinkDownloadProgress } from '../lib/linkDownloader';
import { Clapperboard } from 'lucide-react';
import { DEFAULT_CANVAS_SETTINGS } from '../types/recap';
import type {
  AspectPreset,
  BgmConfig,
  CanvasSettings,
  RecapResult,
  RecapStylePreset,
  SavedLongVideoProject,
  ServerCapabilities,
  SubtitleStyleConfig,
  TranscriptionEngine,
  VideoPart,
  WatermarkConfig,
} from '../types/recap';

export type SplitWorkspaceView = 'entry' | 'parts' | 'wizard' | 'manual' | 'voice' | 'editor';

interface LongVideoSplitDrawerProps {
  open: boolean;
  initialView?: SplitWorkspaceView;
  onClose: () => void;
  file: File | null;
  videoTitle: string;
  onVideoTitleChange: (title: string) => void;
  durationSec: number;
  parts: VideoPart[];
  onPartsChange: (parts: VideoPart[]) => void;
  activeChunkMinutes: number | null;
  onActiveChunkChange: (mins: number | null) => void;
  canvas: CanvasSettings;
  onCanvasChange: (next: CanvasSettings) => void;
  speed: number;
  onSpeedChange: (speed: number) => void;
  subtitleStyle: SubtitleStyleConfig;
  onSubtitleStyleChange: (next: SubtitleStyleConfig) => void;
  engine: TranscriptionEngine;
  onEngineChange: (engine: TranscriptionEngine) => void;
  capabilities: ServerCapabilities;
  stylePreset: RecapStylePreset;
  onStylePresetChange: (preset: RecapStylePreset) => void;
  characterNotes: string;
  onCharacterNotesChange: (val: string) => void;
  watermark: WatermarkConfig;
  onWatermarkChange: (next: WatermarkConfig) => void;
  watermarkLogoUrl: string | null;
  onWatermarkLogoSelect: (file: File | null) => void;
  bgm: BgmConfig;
  onBgmChange: (next: BgmConfig) => void;
  bgmFile: File | null;
  onBgmFileSelect: (file: File | null) => void;
  savedProjects: SavedLongVideoProject[];
  onDeleteSavedProject: (id: string) => void;
  onFileSelect: (file: File) => void;
  onLoadUrl: (
    url: string,
    onProgress?: (meta: LinkDownloadProgress) => void,
    signal?: AbortSignal
  ) => Promise<void>;
  isProcessing: boolean;
  isBatchRunning: boolean;
  batchStatusText: string;
  onBatchRecapAll: () => void;
  onStopBatch: () => void;
  onRecapPart: (part: VideoPart) => Promise<void>;
  onOpenRecapForPart?: (part: VideoPart) => void;
  onRunWizard: (
    opts: RecapToRecapRunOptions,
    onProgress: (percent: number, message: string, stageIdx: number) => void,
    signal: AbortSignal
  ) => Promise<{
    recap: RecapResult;
    audioUrl: string;
    audioMime: string;
  }>;
  onDubPart: (part: VideoPart) => Promise<void>;
  onConfirmManualMerge: () => void;
  onViewInResult: (recap: RecapResult) => void;
  onRestoreBackup?: (backup: ProjectDraftBackup) => void;
}

const CHUNK_OPTIONS = [1, 2, 3, 4, 5, 10, 15, 20, 30, 45, 60, 90];
const SCALE_PRESETS = [50, 75, 100, 150, 200];
const SPEED_PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0];
const LARGE_FILE_WARN_BYTES = 180 * 1024 * 1024;
const MAX_TOTAL_CAP_SEC = 4 * 60 * 60;

const BG_COLORS = [
  { id: 'blur', label: 'Blur', swatch: 'linear-gradient(135deg,#3b82f6,#facc15,#10b981)' },
  { id: '#000000', label: 'အမဲ', swatch: '#000000' },
  { id: '#ffffff', label: 'အဖြူ', swatch: '#ffffff' },
  { id: '#2c353d', label: 'မီးခိုး', swatch: '#2c353d' },
  { id: '#f3eadb', label: 'မုန့်နှစ်', swatch: '#f3eadb' },
  { id: '#1d3154', label: 'နီဗီ', swatch: '#1d3154' },
  { id: '#4c1d95', label: 'ခရမ်း', swatch: '#4c1d95' },
  { id: '#14532d', label: 'အစိမ်း', swatch: '#14532d' },
  { id: '#7f1d1d', label: 'အနီ', swatch: '#7f1d1d' },
  { id: '#d9a441', label: 'ရွှေရောင်', swatch: '#d9a441' },
];

const ASPECT_OPTIONS: Array<{ id: AspectPreset; label: string }> = [
  { id: 'original', label: 'original' },
  { id: '9:16', label: '9:16' },
  { id: '3:4', label: '3:4' },
  { id: '16:9', label: '16:9' },
  { id: '1:1', label: '1:1' },
];

export function LongVideoSplitDrawer({
  open,
  initialView,
  onClose,
  file,
  videoTitle,
  onVideoTitleChange,
  durationSec,
  parts,
  onPartsChange,
  activeChunkMinutes,
  onActiveChunkChange,
  canvas,
  onCanvasChange,
  speed,
  onSpeedChange,
  subtitleStyle,
  onSubtitleStyleChange,
  engine,
  onEngineChange,
  capabilities,
  stylePreset,
  onStylePresetChange,
  characterNotes,
  onCharacterNotesChange,
  watermark,
  onWatermarkChange,
  watermarkLogoUrl,
  onWatermarkLogoSelect,
  bgm,
  onBgmChange,
  bgmFile,
  onBgmFileSelect,
  savedProjects,
  onDeleteSavedProject,
  onFileSelect,
  onLoadUrl,
  isProcessing,
  isBatchRunning,
  batchStatusText,
  onBatchRecapAll,
  onStopBatch,
  onRecapPart,
  onOpenRecapForPart,
  onRunWizard,
  onDubPart,
  onConfirmManualMerge,
  onViewInResult,
  onRestoreBackup,
}: LongVideoSplitDrawerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draftInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [view, setView] = useState<SplitWorkspaceView>('entry');
  const [linkInput, setLinkInput] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [linkProgress, setLinkProgress] = useState<LinkDownloadProgress | null>(null);
  const linkAbortRef = useRef<AbortController | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [playingPartId, setPlayingPartId] = useState<string | null>(null);
  const [openTool, setOpenTool] = useState<'none' | 'canvas' | 'speed' | 'style'>('none');
  const [isFindingPeaks, setIsFindingPeaks] = useState(false);
  const [peakNote, setPeakNote] = useState('');
  const [busyPartId, setBusyPartId] = useState<string | null>(null);
  const [busyPartAction, setBusyPartAction] = useState<string>('');
  const [partNotice, setPartNotice] = useState('');
  const [wizardPartId, setWizardPartId] = useState<string | null>(null);
  const [wizardInitialMode, setWizardInitialMode] = useState<'wizard' | 'done'>('wizard');
  const [subtitleMenuPartId, setSubtitleMenuPartId] = useState<string | null>(null);
  const [activeToolPartId, setActiveToolPartId] = useState<string | null>(null);

  const isAudioFile = file
    ? file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name)
    : false;

  // Sync view when drawer opens
  useEffect(() => {
    if (!open) return;
    if (initialView === 'manual') {
      setView('manual');
    } else if (initialView === 'parts' && file) {
      setView('parts');
    } else if (initialView === 'entry') {
      setView('entry');
    } else {
      setView(file ? 'parts' : 'entry');
    }
  }, [open, initialView, file]);

  // Escape closes drawer cleanly
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && view !== 'wizard') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, view, onClose]);

  useEffect(() => {
    if (!file || isAudioFile) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file, isAudioFile]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
  }, [speed, previewUrl]);

  useEffect(() => {
    if (!playingPartId || !videoRef.current) return;
    const part = parts.find((p) => p.id === playingPartId);
    if (!part) return;
    const video = videoRef.current;

    const handleTimeUpdate = () => {
      if (video.currentTime >= part.endSec) {
        video.pause();
        setPlayingPartId(null);
      }
    };

    video.addEventListener('timeupdate', handleTimeUpdate);
    return () => video.removeEventListener('timeupdate', handleTimeUpdate);
  }, [playingPartId, parts]);

  if (!open) return null;

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    onFileSelect(picked);
    setLinkError('');
    setPartNotice('');
    e.target.value = '';
  };

  const handleContinueFromEntry = () => {
    if (!file) {
      fileInputRef.current?.click();
      return;
    }
    setView('parts');
  };

  const handleSubmitLink = async () => {
    setLinkError('');
    if (!linkInput.trim()) {
      setLinkError('ဗီဒီယိုလင့်ခ်ကို အရင်ထည့်ပေးပါ။');
      return;
    }
    const controller = new AbortController();
    linkAbortRef.current?.abort();
    linkAbortRef.current = controller;
    setLinkBusy(true);
    setLinkProgress({
      percent: 3,
      platformLabel: detectLinkPlatformLabel(linkInput),
      message: 'လင့်ခ်ကို စစ်ဆေးနေပါသည်...',
    });
    try {
      const res = await downloadVideoFromLink(
        linkInput.trim(),
        (meta) => {
          setLinkProgress(meta);
        },
        controller.signal
      );
      onFileSelect(res.file);
      onVideoTitleChange(res.title);
      setLinkProgress(null);
      setPartNotice(`${res.platformLabel} မှ "${res.title}" ကို ရယူပြီးပါပြီ ✓`);
      setView('parts');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setLinkError('ဒေါင်းလုဒ်ဆွဲယူမှုကို ရပ်တန့်လိုက်ပါပြီ။');
      } else {
        setLinkError(
          err instanceof Error ? err.message : 'လင့်ခ်မှ ဗီဒီယို ရယူ၍မရပါ။'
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

  const handleCancelLink = () => {
    linkAbortRef.current?.abort();
    linkAbortRef.current = null;
  };

  const handlePasteLink = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt) {
        setLinkInput(txt.trim());
        setLinkError('');
      }
    } catch {
      setLinkError('Clipboard ဖတ်၍မရပါ။ လင့်ခ်ကို ကိုယ်တိုင် paste လုပ်ပေးပါ။');
    }
  };

  const handleSelectChunk = (mins: number) => {
    if (durationSec <= 0) return;
    const nextParts = buildSplitParts(durationSec, mins);
    onActiveChunkChange(mins);
    setPeakNote('');
    onPartsChange(nextParts);
  };

  const handleFindPeaks = async () => {
    if (!file || durationSec <= 0) return;
    setIsFindingPeaks(true);
    setPeakNote('');
    onActiveChunkChange(null);
    try {
      const clipLen =
        durationSec > 300 ? 90 : durationSec > 120 ? 60 : Math.min(45, durationSec);
      const { clips, analyzedAudio } = await detectPeakClips(file, durationSec, clipLen, 5);
      onPartsChange(clips);
      setPeakNote(
        analyzedAudio
          ? `အသံအားနှင့် စကားပြော အကောင်းဆုံးအပိုင်း ${clips.length} ပိုင်း ရှာတွေ့ပါပြီ။`
          : `ဗီဒီယိုကြာချိန်အလိုက် အပိုင်း ${clips.length} ပိုင်း ရွေးပေးထားပါသည်။`
      );
    } finally {
      setIsFindingPeaks(false);
    }
  };

  const handleTogglePlayPart = (part: VideoPart) => {
    const video = videoRef.current;
    if (!video) return;
    if (playingPartId === part.id) {
      video.pause();
      setPlayingPartId(null);
      return;
    }
    video.currentTime = part.startSec;
    video.playbackRate = speed;
    video.play().catch(() => undefined);
    setPlayingPartId(part.id);
    video.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleDownloadPartAudio = async (part: VideoPart) => {
    if (!file) return;
    setPartNotice('');
    // If part has synthesized dubbing audio, download that directly
    if (part.dubAudioUrl) {
      const ext = part.dubAudioMime?.includes('wav') ? 'wav' : 'mp3';
      const a = document.createElement('a');
      a.href = part.dubAudioUrl;
      a.download = `mini-recap-part-${part.index}-dub.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return;
    }
    // Otherwise extract real WAV slice on-device
    setBusyPartId(part.id);
    setBusyPartAction('download');
    try {
      const blob = await extractPartWavBlob(file, part.startSec, part.endSec);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mini-recap-part-${part.index}.wav`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setPartNotice(`${part.label} အသံဖိုင် (.wav) ဒေါင်းလုဒ်ဆွဲပြီးပါပြီ။`);
    } catch {
      setPartNotice('ဤအပိုင်း၏ အသံဖိုင်ကို စက်ထဲမှ ခွဲထုတ်၍ မရပါ။ MP4 ဖိုင်ဖြင့် ပြန်စမ်းပေးပါ။');
    } finally {
      setBusyPartId(null);
      setBusyPartAction('');
    }
  };

  const handlePartRecap = async (part: VideoPart) => {
    setPartNotice('');
    setBusyPartId(part.id);
    setBusyPartAction('recap');
    try {
      await onRecapPart(part);
      setPartNotice(`${part.label} Recap ပြီးစီးပါပြီ။`);
    } finally {
      setBusyPartId(null);
      setBusyPartAction('');
    }
  };

  const handlePartDubbing = async (part: VideoPart) => {
    setPartNotice('');
    setBusyPartId(part.id);
    setBusyPartAction('dub');
    try {
      await onDubPart(part);
      setPartNotice(`${part.label} Edge TTS အသံထုတ်ပြီးပါပြီ။`);
    } catch (err) {
      setPartNotice(err instanceof Error ? err.message : 'အသံထုတ်ရာတွင် အမှားဖြစ်သွားပါသည်။');
    } finally {
      setBusyPartId(null);
      setBusyPartAction('');
    }
  };

  const openWizardForPart = (part: VideoPart) => {
    setWizardPartId(part.id);
    setWizardInitialMode(part.recapToRecapReady && part.pastedScript ? 'done' : 'wizard');
    setView('wizard');
  };

  const openVoiceLinesForPart = (part: VideoPart) => {
    setActiveToolPartId(part.id);
    setView('voice');
  };

  const openEditorForPart = (part: VideoPart) => {
    setActiveToolPartId(part.id);
    setView('editor');
  };

  const handleUpdatePartPatch = (partId: string, patch: Partial<VideoPart>) => {
    onPartsChange(parts.map((p) => (p.id === partId ? { ...p, ...patch } : p)));
  };

  const wizardPart = wizardPartId ? parts.find((p) => p.id === wizardPartId) : null;
  const activeToolPart =
    (activeToolPartId ? parts.find((p) => p.id === activeToolPartId) : null) ||
    parts.find((p) => (p.pastedScript || '').trim().length > 0) ||
    parts[0] ||
    null;
  const completedCount = parts.filter((p) => (p.pastedScript || '').trim().length > 0).length;
  const effectiveSpeedDuration = durationSec > 0 ? durationSec / speed : 0;

  const aspectClass =
    canvas.aspect === '9:16'
      ? 'aspect-[9/16] max-h-72 mx-auto'
      : canvas.aspect === '16:9'
        ? 'aspect-video'
        : canvas.aspect === '1:1'
          ? 'aspect-square max-h-64 mx-auto'
          : 'aspect-video';

  const bgStyle =
    canvas.background === 'blur'
      ? { backgroundColor: '#12110f' }
      : { backgroundColor: canvas.background };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ဗီဒီယိုရှည် အပိုင်းခွဲ Tool"
      className="fixed inset-0 z-50 flex flex-col bg-canvas text-ink overflow-y-auto"
    >
      {/* Top sticky dark bar (hidden inside Editor because Editor has its own Back + EXPORT header) */}
      {view !== 'editor' ? (
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-obsidian px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (view === 'wizard' || view === 'manual' || view === 'voice') {
                  setView(file ? 'parts' : 'entry');
                } else if (view === 'parts' && !file) {
                  setView('entry');
                } else {
                  onClose();
                }
              }}
              aria-label="နောက်သို့"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 text-stone-200 hover:bg-white/10 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate font-display text-sm font-bold text-gold-bright sm:text-base">
                {view === 'entry'
                  ? 'ဗီဒီယိုရှည် အပိုင်းခွဲ'
                  : view === 'wizard'
                    ? 'Recap to Recap'
                    : view === 'manual'
                      ? 'Manual AI'
                      : view === 'voice'
                        ? 'အသံထုတ်မယ်'
                        : 'အပိုင်းများ'}
              </h2>
            </div>
          </div>

        <div className="flex shrink-0 items-center gap-2">
          {view === 'parts' ? (
            <button
              type="button"
              onClick={() => setView('entry')}
              className="inline-flex min-h-[34px] items-center rounded-lg border border-white/15 px-3 text-xs font-medium text-stone-200 hover:bg-white/10 whitespace-nowrap cursor-pointer"
            >
              ဖိုင်ပြောင်းမယ်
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
      ) : null}

      {/* Main focused workspace body */}
      <div className={`mx-auto w-full flex-1 ${view === 'editor' ? 'max-w-3xl px-2 py-3 pb-10 sm:px-4 sm:py-5' : 'max-w-2xl px-4 py-5 pb-14 sm:px-6 sm:py-7'}`}>
        {/* VIEW 1: ENTRY (IMG 2, 6, 7, 11) */}
        {view === 'entry' ? (
          <div className="space-y-5">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,audio/*,.mp4,.mov,.webm,.mkv,.m4v,.mp3,.wav,.m4a"
              onChange={handleFileChange}
              className="sr-only"
            />

            <div className="rounded-2xl border border-line bg-surface p-5 space-y-4 shadow-[0_1px_2px_rgba(18,17,15,0.04)]">
              <div>
                <h3 className="text-lg font-bold text-ink">
                  ဗီဒီယိုရှည်ကို ဖုန်းထဲမှာပဲ ထားမယ်
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-ink-secondary sm:text-sm">
                  Video ကို ဆာဗာပေါ် မတင်ပါ။ လိုအပ်တဲ့ အသံကိုပဲ စက်ထဲကနေ ခွဲထုတ်ပို့ပါမယ်။ မူရင်းဖိုင်ကို မရွှေ့မဖျက်ပါနဲ့။
                </p>
                <p className="mt-2 text-xs leading-relaxed text-ink-muted">
                  တင်ပြီးရင် အပိုင်းတစ်ခု ဘယ်လောက်ကြာမလဲ (၁ မိနစ် မှ ၉၀ မိနစ်အထိ၊ စုစုပေါင်း ၄ နာရီအထိ) ရွေးပါ။ အပိုင်းတိုင်းကို ▷ နှိပ်ပြီး ကြည့်လို့ရပြီး ကြိုက်တာကိုပဲ <strong>Recap / Recap to Recap / Dubbing / Subtitles</strong> လုပ်နိုင်ပါတယ်။
                </p>
              </div>

              <div>
                <label
                  htmlFor="long-video-title"
                  className="mb-1.5 block text-xs font-semibold text-ink"
                >
                  ဗီဒီယို ခေါင်းစဉ်
                </label>
                <input
                  id="long-video-title"
                  type="text"
                  value={videoTitle}
                  onChange={(e) => onVideoTitleChange(e.target.value)}
                  placeholder="ဥပမာ - ရုပ်ရှင်အကျဉ်းချုပ် အပိုင်းရှည်"
                  className="min-h-[46px] w-full rounded-xl border border-line-strong bg-canvas/50 px-3.5 text-sm text-ink focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30"
                />
              </div>

              {file ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-gold/40 bg-gold-tint px-3.5 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-ink">{file.name}</p>
                    <p className="text-gold-ink tabular-nums">
                      ကြာချိန် {durationSec > 0 ? formatDisplayDuration(durationSec) : 'စစ်ဆေးနေသည်...'}
                    </p>
                  </div>
                  <Check className="h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
                </div>
              ) : null}

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-canvas px-4 text-sm font-bold text-ink hover:bg-surface-muted cursor-pointer"
                >
                  <Upload className="h-4 w-4 text-gold-ink" aria-hidden="true" />
                  <span>{file ? 'Video ဖိုင် ပြောင်းရွေးမယ်' : 'Video ဖိုင် ရွေးမယ်'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleContinueFromEntry}
                  className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl bg-gold px-4 text-sm font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
                >
                  <span>ဆက်လုပ်မယ်</span>
                </button>
              </div>
            </div>

            {/* Video Link Card */}
            <div className="rounded-2xl border border-line bg-surface p-5 space-y-3 shadow-[0_1px_2px_rgba(18,17,15,0.04)]">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="long-video-link"
                  className="flex items-center gap-1.5 text-xs font-semibold text-ink"
                >
                  <Link2 className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                  <span>Direct Video Link (RedNote / Social)</span>
                </label>
                {detectLinkPlatformLabel(linkInput) ? (
                  <span className="rounded-md bg-gold-soft px-2 py-0.5 text-[11px] font-bold text-gold-bright">
                    {detectLinkPlatformLabel(linkInput)}
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="long-video-link"
                  type="text"
                  inputMode="url"
                  disabled={linkBusy}
                  value={linkInput}
                  onChange={(e) => {
                    setLinkInput(e.target.value);
                    if (linkError) setLinkError('');
                  }}
                  placeholder="RedNote / Facebook / TikTok / YouTube / MP4 (Share Text အပါအဝင်)"
                  className="min-h-[46px] flex-1 rounded-xl border border-line-strong bg-canvas/50 px-3.5 text-sm text-ink focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30 disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={linkBusy}
                  onClick={handlePasteLink}
                  className="min-h-[46px] shrink-0 rounded-xl border border-line-strong bg-canvas px-3 text-xs font-semibold text-ink hover:bg-surface-muted disabled:opacity-50 cursor-pointer"
                >
                  Paste
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-ink-muted">
                RedNote (Xiaohongshu share text အပါအဝင်), Facebook (/share/v/), TikTok, YouTube, Instagram, Bilibili, Douyin, X/Twitter, Vimeo နှင့် .mp4 လင့်ခ်များကို တိုက်ရိုက် ဆွဲယူနိုင်ပါသည်။
              </p>
              {linkBusy && linkProgress ? (
                <div className="space-y-1.5 rounded-xl border border-gold/25 bg-gold-soft/40 p-3">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-ink">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-subtle-spin text-gold-bright" />
                      <span className="truncate">{linkProgress.message}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-gold-bright">
                      {linkProgress.percent}%
                      {linkProgress.speedText ? ` · ${linkProgress.speedText}` : ''}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                    <div
                      className="h-full rounded-full bg-gold transition-all duration-300"
                      style={{ width: `${Math.max(4, Math.min(100, linkProgress.percent))}%` }}
                    />
                  </div>
                </div>
              ) : null}
              {linkError ? (
                <p role="alert" className="text-xs font-medium text-rose-400">
                  {linkError}
                </p>
              ) : null}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={linkBusy}
                  onClick={handleSubmitLink}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl border border-line-strong bg-obsidian text-sm font-bold text-gold-bright hover:bg-obsidian-soft disabled:opacity-50 cursor-pointer"
                >
                  {linkBusy ? (
                    <Loader2 className="h-4 w-4 animate-subtle-spin" aria-hidden="true" />
                  ) : null}
                  <span>{linkBusy ? 'ဆွဲယူနေပါသည်...' : 'Link နဲ့ ဆွဲယူပြီး တင်မယ်'}</span>
                </button>
                {linkBusy ? (
                  <button
                    type="button"
                    onClick={handleCancelLink}
                    className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 text-xs font-bold text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>ရပ်မယ်</span>
                  </button>
                ) : null}
              </div>
            </div>

            {/* Saved Long Videos List + Draft Backup Resume */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-ink">
                  သိမ်းထားတဲ့ ဗီဒီယိုရှည်များ
                </h3>
                <input
                  ref={draftInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const picked = e.target.files?.[0];
                    e.target.value = '';
                    if (!picked) return;
                    try {
                      const backup = await parseProjectDraftBackup(picked);
                      onRestoreBackup?.(backup);
                      setLinkError('');
                      setPartNotice(`Draft "${backup.title}" (${backup.parts.length} ပိုင်း) ကို ပြန်ခေါ်ပြီးပါပြီ ✓`);
                      setView('parts');
                    } catch (err) {
                      setLinkError(
                        err instanceof Error ? err.message : 'Draft ဖိုင် ဖတ်၍မရပါ။'
                      );
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => draftInputRef.current?.click()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-gold/50 bg-gold/15 px-3 text-[11px] font-bold text-gold-bright hover:bg-gold/25 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Draft (.json) ပြန်ခေါ်မယ်</span>
                </button>
              </div>
              {savedProjects.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-line-strong bg-surface/60 p-5 text-center text-xs text-ink-muted">
                  သိမ်းဆည်းထားသော ဗီဒီယိုရှည် ပရောဂျက် မရှိသေးပါ။ ဗီဒီယိုတစ်ခု တင်လိုက်ပါက ဤနေရာတွင် အလိုအလျောက် မှတ်သားပေးပါမည်။
                </div>
              ) : (
                <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
                  {savedProjects.map((proj) => (
                    <li
                      key={proj.id}
                      className="flex items-center justify-between gap-3 p-3.5"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">
                            {proj.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-ink-secondary tabular-nums">
                            {formatDisplayDuration(proj.durationSec)} · {proj.partsCount} ပိုင်း · ပြီးစီး {proj.completedCount}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteSavedProject(proj.id)}
                        aria-label="ဖျက်မယ်"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}

        {/* VIEW 2: PARTS WORKSPACE (IMG 3, 5, 15) */}
        {view === 'parts' ? (
          <div className="space-y-5">
            {/* File Title Card */}
            <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 shadow-[0_1px_2px_rgba(18,17,15,0.04)]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold leading-snug text-ink sm:text-base">
                    {videoTitle || file?.name || 'ရွေးချယ်ထားသော ဗီဒီယို'}
                  </p>
                  <p className="mt-1 font-mono text-xs text-gold-ink tabular-nums">
                    ကြာချိန် {durationSec > 0 ? formatDisplayDuration(durationSec) : 'စစ်ဆေးနေသည်...'}
                    {speed !== 1 && durationSec > 0
                      ? ` · Speed ${speed.toFixed(2)}x → ${formatDisplayDuration(effectiveSpeedDuration)}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenTool(openTool === 'style' ? 'none' : 'style')}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    openTool === 'style'
                      ? 'border-gold bg-obsidian text-gold-bright'
                      : 'border-line-strong bg-canvas text-ink'
                  }`}
                >
                  <Palette className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                  <span>စာလုံးအရောင်</span>
                </button>
              </div>

              {file && file.size > LARGE_FILE_WARN_BYTES ? (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-gold/40 bg-gold-tint px-3 py-2 text-xs text-ink">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
                  <span>
                    ဖိုင် ၁၈၀ MB ထက်ကြီးသဖြင့် <strong>SRT Studio (၄ နာရီအထိ)</strong> သို့မဟုတ် <strong>Manual AI</strong> သုံးရန် အကြံပြုပါသည်။
                  </span>
                </div>
              ) : null}

              {/* Live Video Preview + Canvas / Speed / Color */}
              {previewUrl && !isAudioFile ? (
                <div className="mt-4">
                  <div
                    style={bgStyle}
                    className={`relative w-full overflow-hidden rounded-xl border border-line ${aspectClass}`}
                  >
                    {canvas.background === 'blur' ? (
                      <video
                        src={previewUrl}
                        muted
                        playsInline
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-45 blur-xl"
                      />
                    ) : null}
                    <video
                      ref={videoRef}
                      src={previewUrl}
                      controls
                      playsInline
                      preload="metadata"
                      style={{
                        transform: `scale(${canvas.scalePercent / 100}) ${canvas.mirror ? 'scaleX(-1)' : ''}`,
                      }}
                      className={`relative z-10 h-full w-full transition-transform duration-150 ${
                        canvas.fit === 'fill' ? 'object-cover' : 'object-contain'
                      }`}
                    />

                    {watermark.enabled && (watermarkLogoUrl || watermark.text.trim()) ? (
                      <div
                        style={{ opacity: Math.max(0.2, watermark.opacity / 100) }}
                        className={`pointer-events-none absolute z-20 flex items-center gap-1.5 rounded-lg bg-black/45 px-2 py-1 ${watermarkCornerClass(watermark.position)}`}
                      >
                        {watermarkLogoUrl ? (
                          <img
                            src={watermarkLogoUrl}
                            alt=""
                            className="h-5 w-5 rounded object-contain"
                          />
                        ) : null}
                        {watermark.text.trim() ? (
                          <span className="text-[11px] font-bold text-gold-bright whitespace-nowrap">
                            {watermark.text}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="pointer-events-none absolute inset-x-3 bottom-11 z-20 flex justify-center text-center">
                      <span
                        className={`myanmar-prose inline-block max-w-[92%] rounded-md px-2.5 py-0.5 ${subtitleBgClass(subtitleStyle.bgMode)}`}
                        style={{
                          color: subtitleStyle.textColor,
                          fontSize: `${Math.max(12, Math.min(22, Math.round(subtitleStyle.fontSize * 0.78)))}px`,
                          fontWeight: subtitleStyle.bold ? 700 : 400,
                          textShadow: subtitleTextShadow(subtitleStyle),
                          lineHeight: 1.45,
                        }}
                      >
                        {playingPartId
                          ? `${parts.find((p) => p.id === playingPartId)?.label ?? 'အပိုင်း'} · စာတန်းထိုး နမူနာ`
                          : 'မြန်မာ စာတန်းထိုး အရောင် နမူနာ'}
                      </span>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOpenTool(openTool === 'canvas' ? 'none' : 'canvas')}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold cursor-pointer ${
                        openTool === 'canvas'
                          ? 'bg-obsidian text-gold-bright'
                          : 'bg-surface-muted text-ink hover:bg-line'
                      }`}
                    >
                      <LayoutTemplate className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Canvas ({canvas.aspect})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setOpenTool(openTool === 'speed' ? 'none' : 'speed')}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold tabular-nums cursor-pointer ${
                        openTool === 'speed'
                          ? 'bg-obsidian text-gold-bright'
                          : 'bg-surface-muted text-ink hover:bg-line'
                      }`}
                    >
                      <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Speed ({speed.toFixed(2)}x)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setOpenTool(openTool === 'style' ? 'none' : 'style')}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold cursor-pointer ${
                        openTool === 'style'
                          ? 'bg-obsidian text-gold-bright'
                          : 'bg-surface-muted text-ink hover:bg-line'
                      }`}
                    >
                      <span
                        className="h-3 w-3 rounded-sm border border-black/20"
                        style={{ backgroundColor: subtitleStyle.textColor }}
                        aria-hidden="true"
                      />
                      <span>စာလုံးအရောင်</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Canvas Tool Panel */}
            {openTool === 'canvas' ? (
              <div className="rounded-2xl border border-gold/40 bg-obsidian p-4 text-stone-100 space-y-4 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-gold-bright">Canvas</h3>
                  <button
                    type="button"
                    onClick={() => setOpenTool('none')}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-300 hover:bg-white/10 cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div>
                  <p className="mb-1.5 text-stone-300">ဗီဒီယို အချိုး</p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {ASPECT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onCanvasChange({ ...canvas, aspect: opt.id })}
                        className={`min-h-[36px] rounded-lg border font-mono font-medium cursor-pointer ${
                          canvas.aspect === opt.id
                            ? 'border-gold bg-gold text-obsidian'
                            : 'border-white/15 bg-white/5 text-stone-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onCanvasChange({ ...canvas, fit: 'fill' })}
                    className={`min-h-[38px] rounded-lg border font-medium cursor-pointer ${
                      canvas.fit === 'fill'
                        ? 'border-gold bg-gold/20 text-gold-bright'
                        : 'border-white/15 bg-white/5 text-stone-200'
                    }`}
                  >
                    Fill · ဘောင်ဖြည့်
                  </button>
                  <button
                    type="button"
                    onClick={() => onCanvasChange({ ...canvas, fit: 'fit' })}
                    className={`min-h-[38px] rounded-lg border font-medium cursor-pointer ${
                      canvas.fit === 'fit'
                        ? 'border-gold bg-gold/20 text-gold-bright'
                        : 'border-white/15 bg-white/5 text-stone-200'
                    }`}
                  >
                    Fit · အပြည့်ပြ
                  </button>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-stone-300">ဗီဒီယို အရွယ်</span>
                    <span className="font-mono font-semibold text-gold-bright tabular-nums">
                      {canvas.scalePercent}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={200}
                    step={1}
                    value={canvas.scalePercent}
                    onChange={(e) =>
                      onCanvasChange({ ...canvas, scalePercent: Number(e.target.value) })
                    }
                    className="w-full accent-[#d9a441]"
                  />
                  <div className="mt-2 grid grid-cols-5 gap-1.5">
                    {SCALE_PRESETS.map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => onCanvasChange({ ...canvas, scalePercent: pct })}
                        className={`min-h-[32px] rounded-lg border font-mono text-[11px] cursor-pointer ${
                          canvas.scalePercent === pct
                            ? 'border-gold bg-gold text-obsidian font-semibold'
                            : 'border-white/15 bg-white/5 text-stone-200'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-5 gap-2">
                  {BG_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onCanvasChange({ ...canvas, background: c.id })}
                      style={{ background: c.swatch }}
                      title={c.label}
                      className={`flex h-9 items-center justify-center rounded-lg border-2 text-[10px] font-bold cursor-pointer ${
                        canvas.background === c.id
                          ? 'border-gold ring-2 ring-gold/50'
                          : 'border-white/20'
                      } ${c.id === 'blur' ? 'text-white drop-shadow' : ''}`}
                    >
                      {c.id === 'blur' ? 'Blur' : ''}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between border-t border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={() => onCanvasChange({ ...canvas, mirror: !canvas.mirror })}
                    className="inline-flex min-h-[36px] items-center gap-2 text-stone-200 cursor-pointer"
                  >
                    <FlipHorizontal2 className="h-4 w-4 text-gold-bright" aria-hidden="true" />
                    <span>Mirror</span>
                    <span
                      className={`ml-1 inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                        canvas.mirror ? 'bg-gold justify-end' : 'bg-white/20 justify-start'
                      }`}
                    >
                      <span className="h-4 w-4 rounded-full bg-white" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onCanvasChange(DEFAULT_CANVAS_SETTINGS)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-white/15 px-3 text-stone-300 hover:bg-white/10 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>ပြန်စမယ်</span>
                  </button>
                </div>
              </div>
            ) : null}

            {/* Speed Panel */}
            {openTool === 'speed' ? (
              <div className="rounded-2xl border border-gold/40 bg-obsidian p-4 text-stone-100 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-gold-bright">
                    Speed ({speed.toFixed(2)}x)
                  </h3>
                  <button
                    type="button"
                    onClick={() => setOpenTool('none')}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-300 hover:bg-white/10 cursor-pointer"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={speed}
                  onChange={(e) => onSpeedChange(Number(e.target.value))}
                  className="w-full accent-[#d9a441]"
                />
                <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                  {SPEED_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onSpeedChange(preset)}
                      className={`min-h-[34px] rounded-lg border font-mono cursor-pointer ${
                        Math.abs(speed - preset) < 0.01
                          ? 'border-gold bg-gold text-obsidian font-semibold'
                          : 'border-white/15 bg-white/5 text-stone-200'
                      }`}
                    >
                      {preset}x
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Subtitle Style Panel */}
            {openTool === 'style' ? (
              <SubtitleStylePanel
                style={subtitleStyle}
                onChange={onSubtitleStyleChange}
                onClose={() => setOpenTool('none')}
                variant="dark"
              />
            ) : null}

            {/* AI PeakCut Clips Card */}
            <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-ink">
                <Flame className="h-4 w-4 text-gold-ink" aria-hidden="true" />
                <span>AI PeakCut Clips (အကောင်းဆုံးအပိုင်းများ)</span>
              </div>
              <p className="text-xs leading-relaxed text-ink-secondary">
                ဗီဒီယိုထဲက အသံကျယ်လောင်မှု၊ စကားပြောသံနှင့် အကောင်းဆုံးအခိုက်အတန့် (Clips) တွေကို PeakCut စနစ်ဖြင့် AI က အလိုအလျောက် ရွေးထုတ်ပေးပါမည်။
              </p>
              <button
                type="button"
                disabled={isFindingPeaks || durationSec <= 0 || isProcessing}
                onClick={handleFindPeaks}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-obsidian text-sm font-bold text-gold-bright hover:bg-obsidian-soft disabled:opacity-50 cursor-pointer"
              >
                {isFindingPeaks ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-subtle-spin" aria-hidden="true" />
                    <span>အကောင်းဆုံးအပိုင်းများ ရှာနေသည်...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>AI နဲ့ အကောင်းဆုံးအပိုင်းများ ရှာမယ်</span>
                  </>
                )}
              </button>
              {peakNote ? (
                <p className="text-xs font-semibold text-gold-ink">{peakNote}</p>
              ) : null}
            </div>

            {/* 12-option Chunk Duration Grid (IMG 5 — exact 1..90 min options!) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-ink">
                  အပိုင်းတစ်ခု ဘယ်လောက်ကြာမလဲ
                </h3>
                <span className="text-[11px] font-medium text-ink-muted">
                  ၄ နာရီအထိ
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {CHUNK_OPTIONS.map((mins) => {
                  const count =
                    durationSec > 0
                      ? Math.max(1, Math.ceil(Math.min(durationSec, MAX_TOTAL_CAP_SEC) / (mins * 60)))
                      : 0;
                  const isSelected = activeChunkMinutes === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      disabled={durationSec <= 0 || isProcessing || isBatchRunning}
                      onClick={() => handleSelectChunk(mins)}
                      className={`min-h-[46px] rounded-full border px-3 py-2 text-xs font-semibold transition-colors tabular-nums cursor-pointer disabled:opacity-50 sm:text-sm ${
                        isSelected
                          ? 'border-gold bg-gold text-obsidian shadow-xs'
                          : 'border-line-strong bg-surface text-ink hover:border-gold hover:bg-gold-tint'
                      }`}
                    >
                      {mins} မိနစ်စီ {count > 0 ? `· ${count} ပိုင်း` : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Part Cards List (IMG 3 & IMG 5 — 6 working buttons per part!) */}
            {parts.length > 0 ? (
              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-ink tabular-nums">
                    အပိုင်းများ ({parts.length} ပိုင်း)
                  </h3>
                  {completedCount > 0 ? (
                    <span className="text-xs font-semibold text-gold-ink tabular-nums">
                      ပြီးစီး {completedCount} / {parts.length}
                    </span>
                  ) : null}
                </div>
                <p className="text-xs leading-relaxed text-ink-muted">
                  ▷ နှိပ်ပြီး အပိုင်းတစ်ခုချင်း ကြည့်ပါ။ ကြိုက်တဲ့အပိုင်းကိုပဲ <strong>Recap / Recap to Recap / Dubbing / Subtitles</strong> လုပ်ပါ။
                </p>

                {partNotice ? (
                  <div className="rounded-xl border border-gold/40 bg-gold-tint px-3.5 py-2.5 text-xs font-medium text-ink">
                    {partNotice}
                  </div>
                ) : null}

                <div className="space-y-3">
                  {parts.map((part) => {
                    const isPlaying = playingPartId === part.id;
                    const hasScript = (part.pastedScript || '').trim().length > 0;
                    const isReadyWizard = Boolean(part.recapToRecapReady && hasScript);
                    const isBusyHere = busyPartId === part.id;

                    return (
                      <div
                        key={part.id}
                        className="rounded-2xl border border-line bg-surface p-4 shadow-[0_1px_2px_rgba(18,17,15,0.04)] space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-bold text-ink tabular-nums">
                            အပိုင်း: {part.index} / {parts.length} · {formatDisplayDuration(part.startSec)} – {formatDisplayDuration(part.endSec)}
                          </p>
                          {hasScript ? (
                            <Check className="h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
                          ) : null}
                        </div>

                        {/* 2×3 Grid matching IMG 3 */}
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={!previewUrl || isAudioFile}
                            onClick={() => handleTogglePlayPart(part)}
                            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full border border-line-strong bg-canvas px-3 text-xs font-semibold text-ink hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
                          >
                            {isPlaying ? (
                              <>
                                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                                <span>ရပ်မယ်</span>
                              </>
                            ) : (
                              <>
                                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>ကြည့်မယ်</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={isBusyHere || !file}
                            onClick={() => handleDownloadPartAudio(part)}
                            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full border border-line-strong bg-canvas px-3 text-xs font-semibold text-ink hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
                          >
                            {isBusyHere && busyPartAction === 'download' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-subtle-spin" aria-hidden="true" />
                            ) : (
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>ဒေါင်းလုဒ်</span>
                          </button>

                          <button
                            type="button"
                            disabled={isProcessing || isBatchRunning || isBusyHere}
                            onClick={() => {
                              if (onOpenRecapForPart) {
                                onOpenRecapForPart(part);
                              } else {
                                void handlePartRecap(part);
                              }
                            }}
                            className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-semibold cursor-pointer disabled:opacity-45 ${
                              hasScript && !isReadyWizard
                                ? 'border-gold/60 bg-gold-tint text-gold-ink'
                                : 'border-line-strong bg-canvas text-ink hover:border-gold'
                            }`}
                          >
                            {isBusyHere && busyPartAction === 'recap' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-subtle-spin" aria-hidden="true" />
                            ) : null}
                            <span>Recap</span>
                          </button>

                          <button
                            type="button"
                            disabled={isProcessing || isBatchRunning || isBusyHere}
                            onClick={() => openWizardForPart(part)}
                            className={`inline-flex min-h-[42px] items-center justify-center rounded-full px-3 py-1.5 text-center text-[11px] font-bold leading-tight cursor-pointer disabled:opacity-45 ${
                              isReadyWizard
                                ? 'bg-gold text-obsidian shadow-xs hover:bg-gold-bright'
                                : 'border border-gold/50 bg-obsidian text-gold-bright hover:bg-obsidian-soft'
                            }`}
                          >
                            {isReadyWizard ? 'Recap to Recap · အဆင်သင့်ဖြစ်ပါပြီ' : 'Recap to Recap'}
                          </button>

                          <button
                            type="button"
                            disabled={isProcessing || isBatchRunning || isBusyHere}
                            onClick={() => handlePartDubbing(part)}
                            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full border border-line-strong bg-canvas px-3 text-xs font-semibold text-ink hover:border-gold disabled:opacity-45 cursor-pointer"
                          >
                            {isBusyHere && busyPartAction === 'dub' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-subtle-spin text-gold-ink" aria-hidden="true" />
                            ) : (
                              <Mic className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                            )}
                            <span>{part.dubAudioUrl ? 'အသံပြန်ထုတ်' : 'Dubbing'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setSubtitleMenuPartId(
                                subtitleMenuPartId === part.id ? null : part.id
                              )
                            }
                            className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-semibold cursor-pointer ${
                              subtitleMenuPartId === part.id
                                ? 'border-gold bg-obsidian text-gold-bright'
                                : 'border-line-strong bg-canvas text-ink hover:border-gold'
                            }`}
                          >
                            <Subtitles className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                            <span>Subtitles</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openVoiceLinesForPart(part)}
                            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full border border-line-strong bg-canvas px-3 text-xs font-semibold text-ink hover:border-gold cursor-pointer"
                          >
                            <Mic className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                            <span>အသံ (စာကြောင်း)</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditorForPart(part)}
                            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full border border-gold/60 bg-obsidian px-3 text-xs font-bold text-gold-bright hover:bg-obsidian-soft cursor-pointer"
                          >
                            <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Editor ဖွင့်မယ်</span>
                          </button>
                        </div>

                        {/* Inline Dubbing Audio Player if synthesized */}
                        {part.dubAudioUrl ? (
                          <div className="rounded-xl bg-canvas p-2.5 space-y-1.5">
                            <p className="text-[11px] font-semibold text-gold-ink">
                              အသံထုတ်ပြီး ({part.dubVoiceName || 'သီဟ · Edge TTS'})
                            </p>
                            <audio src={part.dubAudioUrl} controls className="w-full h-9" />
                          </div>
                        ) : null}

                        {/* Inline Subtitle Download Panel */}
                        {subtitleMenuPartId === part.id ? (
                          <div className="rounded-xl border border-gold/40 bg-canvas p-3 space-y-2.5">
                            {hasScript && part.srtCues && part.srtCues.length > 0 ? (
                              <>
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      triggerSrtDownload(
                                        buildSrtContent(part.srtCues || []),
                                        `${videoTitle || 'recap'}-part-${part.index}`
                                      )
                                    }
                                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-obsidian px-3 text-xs font-bold text-gold-bright cursor-pointer"
                                  >
                                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>.srt ဒေါင်းလုဒ်</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      triggerAssDownload(
                                        part.srtCues || [],
                                        `${videoTitle || 'recap'}-part-${part.index}`,
                                        subtitleStyle
                                      )
                                    }
                                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-gold bg-gold-tint px-3 text-xs font-bold text-gold-ink cursor-pointer"
                                  >
                                    <span
                                      className="h-2.5 w-2.5 rounded-sm border border-black/20"
                                      style={{ backgroundColor: subtitleStyle.textColor }}
                                      aria-hidden="true"
                                    />
                                    <span>.ass (အရောင်ပါ)</span>
                                  </button>
                                </div>
                              </>
                            ) : (
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="text-ink-secondary">
                                  စာတန်းထိုးထုတ်ရန် ဤအပိုင်းကို အရင် Recap လုပ်ပေးပါ။
                                </span>
                                <button
                                  type="button"
                                  disabled={isProcessing || isBatchRunning}
                                  onClick={() => handlePartRecap(part)}
                                  className="shrink-0 rounded-lg bg-gold px-3 py-1.5 font-bold text-obsidian cursor-pointer"
                                >
                                  Recap လုပ်မယ်
                                </button>
                              </div>
                            )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {/* Batch Auto-Translate All & Manual AI Actions */}
                <div className="space-y-2.5 pt-2">
                  {isBatchRunning ? (
                    <div className="rounded-xl border border-gold bg-gold-tint p-3 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-ink">
                        <Loader2 className="h-4 w-4 shrink-0 animate-subtle-spin text-gold-ink" aria-hidden="true" />
                        <span className="truncate">{batchStatusText || 'ဆက်တိုက် ဘာသာပြန်နေပါသည်...'}</span>
                      </div>
                      <button
                        type="button"
                        onClick={onStopBatch}
                        className="shrink-0 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-bold text-ink cursor-pointer"
                      >
                        ရပ်မယ်
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isProcessing || !file || file.size > LARGE_FILE_WARN_BYTES}
                      onClick={onBatchRecapAll}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-50 cursor-pointer"
                    >
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {completedCount > 0 && completedCount < parts.length
                          ? `ကျန်နေသော အပိုင်း (${parts.length - completedCount}) ဆက်တိုက် ဘာသာပြန်မယ်`
                          : `အပိုင်းအားလုံး (${parts.length} ပိုင်း) ဆက်တိုက် ဘာသာပြန်မယ်`}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isProcessing || isBatchRunning}
                    onClick={() => setView('manual')}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-obsidian text-sm font-bold text-gold-bright hover:bg-obsidian-soft disabled:opacity-50 cursor-pointer"
                  >
                    <Scissors className="h-4 w-4" aria-hidden="true" />
                    <span>Manual AI ဖြင့် အပိုင်းလိုက် ({parts.length} ပိုင်း) ဆက်လုပ်မယ်</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const backup = buildProjectDraftBackup({
                        title: videoTitle || file?.name || 'Mini Recap Project',
                        fileName: file?.name || '',
                        durationSec,
                        chunkMinutes: activeChunkMinutes,
                        parts,
                        canvas,
                        speed,
                        subtitleStyle,
                        watermark,
                        bgm,
                        stylePreset,
                        characterNotes,
                      });
                      triggerDraftBackupDownload(backup);
                      setPartNotice(`Project Draft (.json · ${parts.length} ပိုင်း) ကို သိမ်းဆည်းပြီးပါပြီ ✓`);
                    }}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-gold/40 bg-gold/10 text-xs font-bold text-gold-bright hover:bg-gold/20 cursor-pointer"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Project Draft Backup သိမ်းမယ် (.json)</span>
                  </button>

                  <AutoMergePartsCard
                    ffmpegReady={Boolean(capabilities.ffmpegReady)}
                    defaultTitle={videoTitle || file?.name || 'mini-recap'}
                  />
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* VIEW 3: RECAP TO RECAP 3-STEP WIZARD */}
        {view === 'wizard' && wizardPart ? (
          <RecapToRecapWizard
            file={file}
            videoTitle={videoTitle || file?.name || 'Mini Recap'}
            part={wizardPart}
            totalParts={parts.length}
            subtitleStyle={subtitleStyle}
            canvas={canvas}
            speed={speed}
            stylePreset={stylePreset}
            onStylePresetChange={onStylePresetChange}
            characterNotes={characterNotes}
            onCharacterNotesChange={onCharacterNotesChange}
            watermark={watermark}
            onWatermarkChange={onWatermarkChange}
            watermarkLogoUrl={watermarkLogoUrl}
            onWatermarkLogoSelect={onWatermarkLogoSelect}
            bgm={bgm}
            onBgmChange={onBgmChange}
            bgmFile={bgmFile}
            onBgmFileSelect={onBgmFileSelect}
            initialMode={wizardInitialMode}
            onBack={() => setView('parts')}
            onOpenManualAi={() => setView('manual')}
            onRunRecapForWizard={onRunWizard}
            onApplyCopyrightCanvas={() =>
              onCanvasChange({
                ...canvas,
                scalePercent: Math.max(canvas.scalePercent, 106),
                mirror: true,
              })
            }
            onViewInResult={(recap) => {
              onViewInResult(recap);
              onClose();
            }}
          />
        ) : null}

        {/* VIEW 4: MANUAL AI PART-BY-PART (with AssemblyAI / Gemini engine picker) */}
        {view === 'manual' ? (
          <ManualAiSection
            file={file}
            parts={parts}
            onPartsChange={onPartsChange}
            engine={engine}
            onEngineChange={onEngineChange}
            capabilities={capabilities}
            characterNotes={characterNotes}
            onCharacterNotesChange={onCharacterNotesChange}
            onConfirmMerge={() => {
              onConfirmManualMerge();
              onClose();
            }}
            onProceedToVoiceLines={() => {
              const firstFilled = parts.find((p) => (p.pastedScript || '').trim().length > 0) || parts[0];
              if (firstFilled) {
                setActiveToolPartId(firstFilled.id);
              }
              setView('voice');
            }}
          />
        ) : null}

        {/* VIEW 5: PER-LINE VOICE GENERATION (Edge TTS + Mic Self-Record) */}
        {view === 'voice' && activeToolPart ? (
          <VoiceLinesView
            part={activeToolPart}
            onUpdatePart={handleUpdatePartPatch}
            onOpenEditor={(updatedPart) => {
              handleUpdatePartPatch(updatedPart.id, updatedPart);
              setActiveToolPartId(updatedPart.id);
              setView('editor');
            }}
            onBack={() => setView('parts')}
          />
        ) : null}

        {/* VIEW 6: MINI VIDEO EDITOR & 720p-4K EXPORT STUDIO */}
        {view === 'editor' && activeToolPart ? (
          <PartVideoEditor
            file={file}
            part={activeToolPart}
            videoTitle={videoTitle || file?.name || 'Mini Recap'}
            canvas={canvas}
            onCanvasChange={onCanvasChange}
            speed={speed}
            onSpeedChange={onSpeedChange}
            subtitleStyle={subtitleStyle}
            onSubtitleStyleChange={onSubtitleStyleChange}
            watermark={watermark}
            onWatermarkChange={onWatermarkChange}
            watermarkLogoUrl={watermarkLogoUrl}
            onWatermarkLogoSelect={onWatermarkLogoSelect}
            bgm={bgm}
            onBgmChange={onBgmChange}
            bgmFile={bgmFile}
            onBgmFileSelect={onBgmFileSelect}
            ffmpegReady={Boolean(capabilities.ffmpegReady)}
            onSavePart={handleUpdatePartPatch}
            onBack={() => setView('parts')}
            onGoHome={onClose}
          />
        ) : null}
      </div>
    </div>
  );
}
