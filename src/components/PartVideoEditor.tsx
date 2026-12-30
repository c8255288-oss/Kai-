import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Crop,
  Download,
  Droplets,
  Eye,
  FlipHorizontal2,
  Gauge,
  LayoutTemplate,
  Loader2,
  Maximize2,
  Music,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Sparkles,
  Star,
  Subtitles,
  Trash2,
  Undo2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { exportBurnedVideo, getExportEstimate } from '../lib/exportVideo';
import { exportWithTurboFfmpeg } from '../lib/fastExport';
import { CopyrightShieldPanel } from './CopyrightShieldPanel';
import { SafeZoneOverlay, SafeZoneSelector } from './SafeZoneOverlay';
import {
  SFX_PRESETS,
  VOICE_TONE_PRESETS,
  previewSfxSound,
  triggerSfxDownload,
} from '../lib/sfxPack';
import { formatDisplayDuration, subtitleBgClass, subtitleTextShadow } from '../lib/srt';
import {
  DEFAULT_BLUR_REGION,
  DEFAULT_CANVAS_SETTINGS,
  DEFAULT_COPYRIGHT_EFFECT,
} from '../types/recap';
import type {
  AspectPreset,
  BgmConfig,
  BlurRegionConfig,
  CanvasSettings,
  CopyrightEffectConfig,
  EditorClipSegment,
  ExportResolution,
  SafeZonePlatform,
  SfxPresetId,
  SubtitleFontStyle,
  SubtitlePosition,
  SubtitleStyleConfig,
  VideoPart,
  VoiceTonePreset,
  WatermarkConfig,
  WatermarkMotionMode,
} from '../types/recap';

type EditorTool =
  | 'none'
  | 'subtitle'
  | 'blur'
  | 'logo'
  | 'speed'
  | 'canvas'
  | 'crop'
  | 'audio'
  | 'hook'
  | 'effect';

interface PartVideoEditorProps {
  file: File | null;
  part: VideoPart;
  videoTitle: string;
  canvas: CanvasSettings;
  onCanvasChange: (next: CanvasSettings) => void;
  speed: number;
  onSpeedChange: (speed: number) => void;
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
  ffmpegReady?: boolean;
  onSavePart: (partId: string, patch: Partial<VideoPart>) => void;
  onBack: () => void;
  onGoHome: () => void;
}

const COLOR_SWATCHES = ['#FFFFFF', '#12110F', '#F87171', '#FACC15', '#67E8F9', '#F9A8D4', '#A78BFA'];
const RESOLUTION_OPTIONS: Array<{
  id: ExportResolution;
  label: string;
  hint: string;
}> = [
  { id: '720p', label: '720p HD', hint: 'အမြန်ဆုံး — TikTok/Facebook အတွက် သင့်တော်' },
  { id: '1080p', label: '1080p Full HD', hint: 'YouTube / အရည်အသွေးကောင်း ကြည်လင်' },
  { id: '2k', label: '2K (1440p)', hint: 'ပိုမိုကြည်လင် (Export အချိန် အနည်းငယ်ပိုကြာမည်)' },
  { id: '4k', label: '4K Ultra HD', hint: 'အမြင့်ဆုံး အရည်အသွေး (ဖုန်း/စက် အားကောင်းရန်လို)' },
];

function formatPreciseTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function PartVideoEditor({
  file,
  part,
  videoTitle,
  canvas,
  onCanvasChange,
  speed,
  onSpeedChange,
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
  ffmpegReady = false,
  onSavePart,
  onBack,
  onGoHome,
}: PartVideoEditorProps) {
  const partSpan = Math.max(2, part.endSec - part.startSec);

  const [previewUrl, setPreviewUrl] = useState('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0); // relative to part start
  const [activeTool, setActiveTool] = useState<EditorTool>('none');
  const [selectedSegId, setSelectedSegId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [showExportSheet, setShowExportSheet] = useState(false);
  const [exportResolution, setExportResolution] = useState<ExportResolution>('720p');
  const [exportState, setExportState] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [exportPercent, setExportPercent] = useState(0);
  const [exportMsg, setExportMsg] = useState('');
  const [exportDownloadUrl, setExportDownloadUrl] = useState('');
  const [exportExt, setExportExt] = useState('mp4');
  const [exportEngine, setExportEngine] = useState<'ffmpeg' | 'browser'>('ffmpeg');
  const [usedTurboExport, setUsedTurboExport] = useState(false);
  const [originalVolume, setOriginalVolume] = useState(
    part.dubAudioUrl || part.voiceLines?.some((v) => v.audioUrl) ? 0 : 100
  );
  const [dubVolume, setDubVolume] = useState(100);
  const [safeZone, setSafeZone] = useState<SafeZonePlatform>('off');
  const [voiceTone, setVoiceTone] = useState<VoiceTonePreset>('natural');
  const [sfxPreset, setSfxPreset] = useState<SfxPresetId>('none');
  const [sfxAtSec, setSfxAtSec] = useState<number>(0);
  const [sfxVolume, setSfxVolume] = useState<number>(80);
  const [audioOffsetMs, setAudioOffsetMs] = useState<number>(0);
  const [autoFitDub, setAutoFitDub] = useState<boolean>(false);

  // Per-part copyright & blur states
  const [blurRegion, setBlurRegion] = useState<BlurRegionConfig>(
    part.blurRegion || DEFAULT_BLUR_REGION
  );
  const [copyrightEffect, setCopyrightEffect] = useState<CopyrightEffectConfig>(
    part.copyrightEffect || DEFAULT_COPYRIGHT_EFFECT
  );

  // Segments with Undo / Redo stack
  const initialSegments: EditorClipSegment[] = useMemo(() => {
    if (part.clipSegments && part.clipSegments.length > 0) return part.clipSegments;
    return [{ id: `seg-1`, startSec: 0, endSec: Number(partSpan.toFixed(1)) }];
  }, [part.clipSegments, partSpan]);

  const [segments, setSegments] = useState<EditorClipSegment[]>(initialSegments);
  const [undoStack, setUndoStack] = useState<EditorClipSegment[][]>([]);
  const [redoStack, setRedoStack] = useState<EditorClipSegment[][]>([]);

  // AI Hook state
  const [hookBusy, setHookBusy] = useState(false);
  const [hookResult, setHookResult] = useState<{ hook: string; alternatives: string[] } | null>(
    null
  );
  const [hookError, setHookError] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dubRef = useRef<HTMLAudioElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const isAudioFile = file
    ? file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name)
    : false;

  const cues = useMemo(() => {
    if (part.srtCues && part.srtCues.length > 0) return part.srtCues;
    if (part.voiceLines && part.voiceLines.length > 0) {
      return part.voiceLines.map((v, i) => ({
        index: i + 1,
        startSec: v.startSec,
        endSec: v.endSec,
        text: v.text,
      }));
    }
    const raw = (part.pastedScript || '').trim();
    if (!raw) return [];
    const lines = raw
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const totalChars = lines.reduce((s, l) => s + Math.max(6, l.length), 0) || 1;
    let cur = 0;
    return lines.map((text, idx) => {
      const slice = Math.max(1.5, partSpan * (Math.max(6, text.length) / totalChars));
      const st = Number(cur.toFixed(2));
      const en = idx === lines.length - 1 ? partSpan : Math.min(partSpan, cur + slice);
      cur = en;
      return { index: idx + 1, startSec: st, endSec: Number(en.toFixed(2)), text };
    });
  }, [part.srtCues, part.voiceLines, part.pastedScript, partSpan]);

  const activeCue = useMemo(
    () => cues.find((c) => currentTime >= c.startSec && currentTime <= c.endSec) || null,
    [cues, currentTime]
  );

  const lineAudioTracks = useMemo(
    () =>
      (part.voiceLines || [])
        .filter((v) => Boolean(v.audioUrl))
        .map((v) => ({
          startSec: v.startSec,
          endSec: v.endSec,
          audioUrl: v.audioUrl as string,
        })),
    [part.voiceLines]
  );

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
    return () => {
      exportAbortRef.current?.abort();
      if (exportDownloadUrl) URL.revokeObjectURL(exportDownloadUrl);
    };
  }, [exportDownloadUrl]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
      videoRef.current.volume = Math.max(0, Math.min(1, originalVolume / 100));
    }
  }, [speed, originalVolume, previewUrl]);

  useEffect(() => {
    if (dubRef.current) {
      dubRef.current.volume = Math.max(0, Math.min(1, dubVolume / 100));
    }
  }, [dubVolume]);

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    const rel = Math.max(0, v.currentTime - part.startSec);

    // Skip deleted segments live during preview
    const hitDeleted = segments.find(
      (s) => s.deleted && rel >= s.startSec && rel < s.endSec - 0.08
    );
    if (hitDeleted) {
      v.currentTime = Math.min(part.endSec, part.startSec + hitDeleted.endSec + 0.04);
      return;
    }

    if (v.currentTime >= part.endSec) {
      v.pause();
      dubRef.current?.pause();
      setIsPlaying(false);
      setCurrentTime(partSpan);
      return;
    }
    setCurrentTime(Math.min(partSpan, rel));
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (isPlaying) {
      v.pause();
      dubRef.current?.pause();
      setIsPlaying(false);
    } else {
      if (v.currentTime < part.startSec || v.currentTime >= part.endSec - 0.1) {
        v.currentTime = part.startSec;
      }
      v.playbackRate = speed;
      v.play().catch(() => undefined);
      if (dubRef.current && part.dubAudioUrl) {
        dubRef.current.currentTime = Math.max(0, v.currentTime - part.startSec);
        dubRef.current.play().catch(() => undefined);
      }
      setIsPlaying(true);
    }
  };

  const seekToRel = (relSec: number) => {
    const clamped = Math.max(0, Math.min(partSpan, relSec));
    setCurrentTime(clamped);
    if (videoRef.current) {
      videoRef.current.currentTime = part.startSec + clamped;
    }
    if (dubRef.current && part.dubAudioUrl) {
      dubRef.current.currentTime = clamped;
    }
  };

  const pushSegments = (next: EditorClipSegment[]) => {
    setUndoStack((prev) => [...prev.slice(-15), segments]);
    setRedoStack([]);
    setSegments(next);
  };

  const handleSplitAtPlayhead = () => {
    const targetIdx = segments.findIndex(
      (s) => currentTime > s.startSec + 0.4 && currentTime < s.endSec - 0.4
    );
    if (targetIdx === -1) {
      setNotice('Split လုပ်ရန် Playhead ကို အပိုင်းအလယ်တစ်နေရာသို့ ရွှေ့ပေးပါ။');
      return;
    }
    const target = segments[targetIdx];
    const t = Number(currentTime.toFixed(1));
    const left: EditorClipSegment = {
      id: `${target.id}-a-${Date.now()}`,
      startSec: target.startSec,
      endSec: t,
      deleted: target.deleted,
    };
    const right: EditorClipSegment = {
      id: `${target.id}-b-${Date.now()}`,
      startSec: t,
      endSec: target.endSec,
      deleted: target.deleted,
    };
    const next = [...segments.slice(0, targetIdx), left, right, ...segments.slice(targetIdx + 1)];
    pushSegments(next);
    setSelectedSegId(right.id);
    setNotice(`${formatPreciseTime(t)} တွင် ဗီဒီယိုကို ၂ ပိုင်း ခွဲပြီးပါပြီ ✓`);
  };

  const handleDeleteSelected = () => {
    const id = selectedSegId || segments.find((s) => currentTime >= s.startSec && currentTime <= s.endSec)?.id;
    if (!id) {
      setNotice('ဖျက်ရန် (သို့) ပြန်ဖော်ရန် ဗီဒီယိုအပိုင်းတစ်ခုကို Timeline တွင် ရွေးပေးပါ။');
      return;
    }
    const next = segments.map((s) => (s.id === id ? { ...s, deleted: !s.deleted } : s));
    pushSegments(next);
    setNotice('ရွေးထားသော အပိုင်းကို ပြောင်းလဲပြီးပါပြီ။');
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, segments]);
    setSegments(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, segments]);
    setSegments(next);
  };

  const handleSaveEdits = () => {
    onSavePart(part.id, {
      clipSegments: segments,
      blurRegion,
      copyrightEffect,
      copyrightProtect: copyrightEffect.enabled,
    });
    setNotice('ပြင်ဆင်ချက်များကို သိမ်းဆည်းပြီးပါပြီ ✓');
  };

  const handleGenerateAiHook = async () => {
    const scriptText = cues.map((c) => c.text).join('\n') || part.pastedScript || '';
    if (!scriptText.trim()) {
      setHookError('Hook ထုတ်ရန် ဇာတ်ညွှန်းစာသား မရှိသေးပါ။');
      return;
    }
    setHookBusy(true);
    setHookError('');
    try {
      const res = await fetch('/api/tools/ai-hook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scriptText, style: 'tiktok_hook' }),
      });
      const json = (await res.json()) as {
        hook?: string;
        alternatives?: string[];
        error?: string;
      };
      if (!res.ok || !json.hook) {
        setHookError(json.error || 'AI Hook ထုတ်၍မရပါ။');
        return;
      }
      setHookResult({ hook: json.hook, alternatives: json.alternatives || [] });
    } catch {
      setHookError('AI Hook ချိတ်ဆက်မှု အဆင်မပြေပါ။');
    } finally {
      setHookBusy(false);
    }
  };

  const handleInsertHookAsFirstCue = (hookText: string) => {
    const existing = cues.slice(0);
    const updatedCues = [
      { index: 1, startSec: 0, endSec: Math.min(4.5, partSpan), text: hookText },
      ...existing.map((c, idx) => ({
        ...c,
        index: idx + 2,
        startSec: Number(Math.max(4.5, c.startSec).toFixed(2)),
        endSec: Number(Math.max(5.2, c.endSec).toFixed(2)),
      })),
    ];
    onSavePart(part.id, {
      srtCues: updatedCues,
      pastedScript: updatedCues.map((c) => c.text).join('\n\n'),
    });
    setNotice('AI Hook ကို အဖွင့် စာတန်းအဖြစ် ထည့်သွင်းပြီးပါပြီ ✓');
  };

  const keptSegmentsCount = useMemo(
    () => segments.filter((s) => !s.deleted && s.endSec - s.startSec >= 0.25).length,
    [segments]
  );
  const hasDeletedSegments = useMemo(() => segments.some((s) => s.deleted), [segments]);
  const hasLineOnlyAudios = !part.dubAudioUrl && lineAudioTracks.length > 0;
  const turboBlockedReason = !ffmpegReady
    ? 'Server FFmpeg မအဆင်သင့်သေးသဖြင့် Browser 1× စနစ်ဖြင့် ထုတ်ပေးပါမည်။'
    : hasDeletedSegments && keptSegmentsCount > 24
      ? 'ဖြတ်ထားသော Clip ၂၄ ခုကျော်နေသဖြင့် Browser 1× စနစ်ဖြင့် ထုတ်ပေးပါမည်။'
      : bgm.enabled && bgm.useBuiltIn && !bgmFile
        ? 'Built-in Ambient BGM သုံးထားသဖြင့် Browser 1× စနစ်ဖြင့် ထုတ်ပေးပါမည်။'
        : '';
  const willUseTurboFfmpeg = exportEngine === 'ffmpeg' && !turboBlockedReason;

  const handleStartExport = async () => {
    if (!file) {
      setNotice('Export ထုတ်ရန် ဗီဒီယိုဖိုင်ကို အရင်ရွေးပေးပါ။');
      return;
    }
    handleSaveEdits();
    setShowExportSheet(false);
    setUsedTurboExport(willUseTurboFfmpeg);
    setExportState('running');
    setExportPercent(2);
    setExportMsg(
      willUseTurboFfmpeg
        ? 'Turbo FFmpeg MP4 Export စတင်ပြင်ဆင်နေပါသည်...'
        : 'ဗီဒီယို Export စတင်ပြင်ဆင်နေပါသည်...'
    );
    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      const exportOpts = {
        videoFile: file,
        startSec: part.startSec,
        endSec: part.endSec,
        dubAudioUrl: part.dubAudioUrl,
        lineAudios: hasLineOnlyAudios ? lineAudioTracks : undefined,
        cues,
        subtitleStyle,
        watermark,
        watermarkLogoUrl,
        blurRegion,
        copyrightEffect,
        clipSegments: segments,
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
        copyrightProtect: copyrightEffect.enabled,
        canvasSettings: canvas,
        resolution: exportResolution,
        speed,
        signal: controller.signal,
        onProgress: (pct: number, msg: string) => {
          setExportPercent(pct);
          setExportMsg(msg);
        },
      };

      const result = willUseTurboFfmpeg
        ? await exportWithTurboFfmpeg(exportOpts, (meta) => {
            setExportPercent(meta.percent);
            setExportMsg(meta.message);
          })
        : await exportBurnedVideo(exportOpts);

      const dlUrl = URL.createObjectURL(result.blob);
      setExportDownloadUrl(dlUrl);
      setExportExt(result.ext);
      setExportPercent(100);
      setExportMsg(
        willUseTurboFfmpeg
          ? 'Turbo FFmpeg MP4 Export အောင်မြင်စွာ ပြီးစီးပါပြီ ✓'
          : 'Export အောင်မြင်စွာ ပြီးစီးပါပြီ ✓'
      );
      setExportState('done');

      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `${(videoTitle || 'mini-recap').replace(/[^\w\u1000-\u109F-]+/g, '-')}-part-${part.index}-${exportResolution}.${result.ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      if (controller.signal.aborted) {
        setExportState('idle');
        setNotice('Export ကို ပယ်ဖျက်လိုက်ပါသည်။');
        return;
      }
      setExportMsg(
        err instanceof Error ? err.message : 'Export ထုတ်ရာတွင် အမှားဖြစ်သွားပါသည်။'
      );
      setExportState('error');
    } finally {
      exportAbortRef.current = null;
    }
  };

  // Watermark live preview positioning for static / bounce / wander
  const watermarkMotionStyle = useMemo(() => {
    const mode = watermark.motionMode || 'static';
    if (mode === 'bounce-corners') {
      const idx = Math.floor(currentTime / 3.5) % 4;
      if (idx === 0) return { top: '10px', left: '10px' };
      if (idx === 1) return { top: '10px', right: '10px' };
      if (idx === 2) return { bottom: '44px', right: '10px' };
      return { bottom: '44px', left: '10px' };
    }
    if (mode === 'wander') {
      const xPct = 8 + (0.5 + 0.42 * Math.sin(currentTime * 0.45)) * 70;
      const yPct = 10 + (0.45 + 0.34 * Math.cos(currentTime * 0.31)) * 60;
      return { top: `${yPct.toFixed(1)}%`, left: `${xPct.toFixed(1)}%` };
    }
    const pos = watermark.position;
    return {
      ...(pos.includes('top') ? { top: '10px' } : { bottom: '44px' }),
      ...(pos.includes('left') ? { left: '10px' } : { right: '10px' }),
    };
  }, [currentTime, watermark.motionMode, watermark.position]);

  const filterCss = copyrightEffect.enabled
    ? `contrast(${copyrightEffect.contrast}%) saturate(${copyrightEffect.saturate}%) brightness(${copyrightEffect.brightness}%) hue-rotate(${copyrightEffect.hueRotate}deg)`
    : undefined;

  const zoomScale =
    (canvas.scalePercent / 100) *
    (copyrightEffect.enabled ? copyrightEffect.zoomPercent / 100 : 1);
  const isMirrored = Boolean(canvas.mirror || (copyrightEffect.enabled && copyrightEffect.mirror));

  const subPosClass =
    subtitleStyle.position === 'top'
      ? 'top-4'
      : subtitleStyle.position === 'middle'
        ? 'top-1/2 -translate-y-1/2'
        : 'bottom-6';

  // Fullscreen Export Progress Screen matching IMG_20261225_181431_656 & 39_511
  if (exportState === 'running' || exportState === 'done' || exportState === 'error') {
    return (
      <div className="flex min-h-[75vh] flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#0d0d0f] p-6 text-center text-white space-y-6">
        <div className="space-y-2">
          <h3 className="text-xl font-bold text-gold-bright">
            {exportState === 'running'
              ? 'ဗီဒီယို ထုတ်နေပါသည်...'
              : exportState === 'done'
                ? 'Export ပြီးစီးပါပြီ ✓'
                : 'Export မအောင်မြင်ပါ'}
          </h3>
          <p className="text-sm text-stone-300">{exportMsg}</p>
        </div>

        <div className="w-full max-w-sm space-y-2">
          <div className="h-3.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gold transition-all duration-300"
              style={{ width: `${Math.max(4, exportPercent)}%` }}
            />
          </div>
          <p className="font-mono text-lg font-bold text-gold-bright tabular-nums">
            {exportPercent}%
          </p>
        </div>

        {exportState === 'running' ? (
          <p className="max-w-xs rounded-xl border border-amber-400/30 bg-amber-950/40 px-4 py-2.5 text-xs leading-relaxed text-amber-200">
            {usedTurboExport
              ? 'Turbo FFmpeg Server ဖြင့် H.264 MP4 အမြန် Encode ပြုလုပ်နေပါသည်။ ပြီးတာနဲ့ ဖိုင်အလိုအလျောက် ဒေါင်းလုဒ်ဆွဲပေးပြီး ယာယီဖိုင်ကို ချက်ချင်း ဖျက်ပေးပါမည်။'
              : '⚠ Export မပြီးမချင်း ဤစာမျက်နှာကို မပိတ်ပါနှင့်။ ဗီဒီယိုကို ဖုန်း/စက်ထဲမှာပဲ တိုက်ရိုက် ထုတ်ပေးနေပါသည်။'}
          </p>
        ) : null}

        <div className="flex w-full max-w-sm flex-col gap-2.5">
          {exportState === 'done' && exportDownloadUrl ? (
            <a
              href={exportDownloadUrl}
              download={`${(videoTitle || 'mini-recap').replace(/[^\w\u1000-\u109F-]+/g, '-')}-part-${part.index}-${exportResolution}.${exportExt}`}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-gold px-5 text-sm font-bold text-obsidian hover:bg-gold-bright"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>ဗီဒီယို ပြန်ဒေါင်းလုဒ်ဆွဲမယ် (.{exportExt})</span>
            </a>
          ) : null}

          {exportState === 'running' ? (
            <button
              type="button"
              onClick={() => exportAbortRef.current?.abort()}
              className="min-h-[46px] rounded-xl border border-red-400/50 bg-red-950/40 px-5 text-sm font-bold text-red-200 cursor-pointer"
            >
              ရပ်မယ်
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setExportState('idle')}
              className="min-h-[46px] rounded-xl border border-white/20 bg-white/10 px-5 text-sm font-semibold text-white cursor-pointer"
            >
              Editor သို့ ပြန်သွားမယ်
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              exportAbortRef.current?.abort();
              onGoHome();
            }}
            className="min-h-[44px] rounded-xl border border-white/15 px-5 text-xs font-medium text-stone-300 hover:bg-white/10 cursor-pointer"
          >
            ပင်မစာမျက်နှာ
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0d0d0f] p-3 text-white shadow-xl sm:p-4">
      {/* Hidden pickers */}
      <input
        ref={logoInputRef}
        type="file"
        accept="image/*"
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          onWatermarkLogoSelect(e.target.files?.[0] || null);
          e.target.value = '';
        }}
        className="sr-only"
      />
      <input
        ref={bgmInputRef}
        type="file"
        accept="audio/*"
        onChange={(e: ChangeEvent<HTMLInputElement>) => {
          onBgmFileSelect(e.target.files?.[0] || null);
          e.target.value = '';
        }}
        className="sr-only"
      />
      {part.dubAudioUrl ? (
        <audio ref={dubRef} src={part.dubAudioUrl} preload="auto" className="hidden" />
      ) : null}

      {/* Top Editor Header matching IMG_20261225_181431_390 */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 px-3 text-xs font-semibold text-stone-200 hover:bg-white/10 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{part.label}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowExportSheet(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gold px-5 text-xs font-extrabold tracking-wide text-obsidian hover:bg-gold-bright cursor-pointer"
        >
          <span>EXPORT</span>
        </button>
      </div>

      {/* Video Preview Stage */}
      <div
        ref={stageRef}
        className={`relative mx-auto w-full overflow-hidden rounded-xl border border-white/15 bg-black ${
          canvas.aspect === '9:16'
            ? 'aspect-[9/16] max-h-[340px]'
            : canvas.aspect === '1:1'
              ? 'aspect-square max-h-[300px]'
              : 'aspect-video'
        }`}
      >
        {previewUrl && !isAudioFile ? (
          <video
            ref={videoRef}
            src={previewUrl}
            playsInline
            preload="metadata"
            onTimeUpdate={handleTimeUpdate}
            onLoadedMetadata={() => {
              if (videoRef.current) {
                videoRef.current.currentTime = part.startSec;
              }
            }}
            style={{
              filter: filterCss,
              transform: `scale(${zoomScale}) ${isMirrored ? 'scaleX(-1)' : ''}`,
            }}
            className={`h-full w-full transition-transform duration-150 ${
              canvas.fit === 'fit' ? 'object-contain' : 'object-cover'
            }`}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-stone-400">
            ဗီဒီယို ဖိုင် မရှိသေးပါ (Audio Preview Only)
          </div>
        )}

        {/* Dual-Screen Split Layout live preview overlay */}
        {canvas.splitLayout === 'dual-top-bottom' ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col">
            <div style={{ height: `${Math.max(40, Math.min(70, canvas.splitRatio ?? 54))}%` }} />
            <div className="h-[3px] w-full bg-gold/90" />
            <div className="flex flex-1 items-center justify-center bg-black/55 px-4 backdrop-blur-md">
              <p className="text-center text-sm font-bold text-gold-bright drop-shadow">
                {canvas.splitTitle?.trim() || 'Dual-Screen Title Card'}
              </p>
            </div>
          </div>
        ) : null}

        {/* Copyright Vignette */}
        {copyrightEffect.enabled && copyrightEffect.vignette ? (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle, rgba(0,0,0,0) 52%, rgba(0,0,0,0.45) 100%)',
            }}
          />
        ) : null}

        {/* Subtitle Cover / Blur Mask Overlay */}
        {blurRegion.enabled ? (() => {
          const style = blurRegion.coverStyle || 'feather';
          const op = Math.max(0.25, Math.min(0.96, (blurRegion.coverOpacity ?? 72) / 100));
          const overlayStyle =
            style === 'dark-bar'
              ? {
                  background: `rgba(8,9,13,${op})`,
                }
              : style === 'gradient-bar'
                ? {
                    backdropFilter: `blur(${Math.max(6, blurRegion.intensity)}px)`,
                    WebkitBackdropFilter: `blur(${Math.max(6, blurRegion.intensity)}px)`,
                    background: `linear-gradient(180deg, rgba(8,9,13,${(op * 0.2).toFixed(2)}) 0%, rgba(8,9,13,${op.toFixed(2)}) 22%, rgba(8,9,13,${op.toFixed(2)}) 78%, rgba(8,9,13,${(op * 0.2).toFixed(2)}) 100%)`,
                  }
                : style === 'feather'
                  ? {
                      backdropFilter: `blur(${Math.max(6, blurRegion.intensity + 2)}px)`,
                      WebkitBackdropFilter: `blur(${Math.max(6, blurRegion.intensity + 2)}px)`,
                      background: `linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,${(op * 0.48).toFixed(2)}) 24%, rgba(0,0,0,${(op * 0.48).toFixed(2)}) 76%, rgba(0,0,0,0) 100%)`,
                    }
                  : {
                      backdropFilter: `blur(${blurRegion.intensity}px)`,
                      WebkitBackdropFilter: `blur(${blurRegion.intensity}px)`,
                      background: 'rgba(0,0,0,0.28)',
                    };
          return (
            <div
              style={{
                left: `${blurRegion.x}%`,
                top: `${blurRegion.y}%`,
                width: `${blurRegion.width}%`,
                height: `${blurRegion.height}%`,
                ...overlayStyle,
              }}
              className="pointer-events-none absolute z-10 rounded-lg border border-dashed border-cyan-300/75"
            />
          );
        })() : null}

        {/* Moving Watermark / Logo */}
        {watermark.enabled && (watermarkLogoUrl || watermark.text.trim()) ? (
          <div
            style={{
              ...watermarkMotionStyle,
              opacity: Math.max(0.2, watermark.opacity / 100),
            }}
            className="pointer-events-none absolute z-20 flex items-center gap-1.5 rounded-lg bg-black/50 px-2 py-1 transition-all duration-500"
          >
            {watermarkLogoUrl ? (
              <img src={watermarkLogoUrl} alt="" className="h-5 w-5 rounded object-contain" />
            ) : null}
            {watermark.text.trim() ? (
              <span className="text-[11px] font-bold text-gold-bright whitespace-nowrap">
                {watermark.text}
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Live Subtitle Overlay with optional Karaoke active word highlight */}
        {subtitleStyle.visible !== false && (activeCue?.text || cues[0]?.text) ? (
          <div className={`pointer-events-none absolute inset-x-3 z-20 flex justify-center text-center ${subPosClass}`}>
            <span
              className={`myanmar-prose inline-block max-w-[92%] rounded-md border border-gold/70 px-2.5 py-1 ${subtitleBgClass(subtitleStyle.bgMode)}`}
              style={{
                fontSize: `${Math.max(12, Math.min(24, Math.round(subtitleStyle.fontSize * 0.72)))}px`,
                fontWeight: subtitleStyle.bold ? 700 : 400,
                textShadow: subtitleTextShadow(subtitleStyle),
                lineHeight: 1.4,
              }}
            >
              {(() => {
                const txt = activeCue?.text || cues[0]?.text || '';
                if (!subtitleStyle.karaoke || !activeCue) {
                  return <span style={{ color: subtitleStyle.textColor }}>{txt}</span>;
                }
                const tokens = txt.split(/\s+/).filter(Boolean);
                const dur = Math.max(0.4, activeCue.endSec - activeCue.startSec);
                const prog = Math.max(0, Math.min(0.99, (currentTime - activeCue.startSec) / dur));
                const activeIdx = Math.floor(prog * tokens.length);
                return tokens.map((tok, i) => (
                  <span
                    key={`${tok}-${i}`}
                    style={{
                      color:
                        i === activeIdx
                          ? subtitleStyle.karaokeColor || '#FFEA00'
                          : subtitleStyle.textColor,
                    }}
                  >
                    {tok}
                    {i < tokens.length - 1 ? ' ' : ''}
                  </span>
                ));
              })()}
            </span>
          </div>
        ) : null}

        {/* TikTok / Reels / Shorts Safe-Zone Guide */}
        <SafeZoneOverlay platform={safeZone} />
      </div>

      {/* Safe-Zone Guide Toggle Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5">
        <SafeZoneSelector value={safeZone} onChange={setSafeZone} />
      </div>

      {/* Playback Controls Bar matching IMG_20261225_181431_390 */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            aria-label="Undo"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-300 hover:bg-white/10 disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            aria-label="Redo"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-300 hover:bg-white/10 disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-gold text-obsidian hover:bg-gold-bright cursor-pointer"
        >
          {isPlaying ? (
            <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
          )}
        </button>

        <div className="flex items-center gap-2">
          <span className="font-mono text-[11px] text-stone-300 tabular-nums">
            {formatPreciseTime(currentTime)} / {formatPreciseTime(partSpan)}
          </span>
          <button
            type="button"
            onClick={() => stageRef.current?.requestFullscreen?.().catch(() => undefined)}
            aria-label="Fullscreen"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-300 hover:bg-white/10 cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Horizontal Scrollable Toolbar matching IMG_20261225_181431_390 & 610 */}
      <div className="flex gap-2 overflow-x-auto pb-1.5 [-ms-overflow-style:none] [scrollbar-width:none]">
        {[
          { id: 'subtitle', label: 'စာတန်း', icon: Subtitles, action: () => setActiveTool(activeTool === 'subtitle' ? 'none' : 'subtitle') },
          { id: 'blur', label: 'Blur', icon: Droplets, action: () => setActiveTool(activeTool === 'blur' ? 'none' : 'blur'), badge: blurRegion.enabled },
          { id: 'logo', label: 'Logo', icon: Eye, action: () => setActiveTool(activeTool === 'logo' ? 'none' : 'logo'), badge: watermark.enabled },
          { id: 'split', label: 'Split', icon: Scissors, action: handleSplitAtPlayhead },
          { id: 'delete', label: 'Delete', icon: Trash2, action: handleDeleteSelected },
          { id: 'speed', label: 'Speed', icon: Gauge, action: () => setActiveTool(activeTool === 'speed' ? 'none' : 'speed') },
          { id: 'canvas', label: 'Canvas', icon: LayoutTemplate, action: () => setActiveTool(activeTool === 'canvas' ? 'none' : 'canvas') },
          { id: 'crop', label: 'Crop', icon: Crop, action: () => setActiveTool(activeTool === 'crop' ? 'none' : 'crop') },
          { id: 'audio', label: 'Audio', icon: Music, action: () => setActiveTool(activeTool === 'audio' ? 'none' : 'audio') },
          { id: 'hook', label: 'AI Hook', icon: Star, action: () => setActiveTool(activeTool === 'hook' ? 'none' : 'hook') },
          { id: 'effect', label: 'Effect', icon: Sparkles, action: () => setActiveTool(activeTool === 'effect' ? 'none' : 'effect'), badge: copyrightEffect.enabled },
        ].map((tool) => {
          const Icon = tool.icon;
          const isActive = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={tool.action}
              className={`relative flex min-w-[60px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                isActive ? 'bg-gold/20 text-gold-bright' : 'text-stone-300 hover:bg-white/10'
              }`}
            >
              {tool.badge ? (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-gold" />
              ) : null}
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="whitespace-nowrap">{tool.label}</span>
            </button>
          );
        })}
      </div>

      {/* Inline Tool Sheet Area */}
      {activeTool === 'subtitle' ? (
        <div className="space-y-3 rounded-xl border border-gold/40 bg-[#1a1824] p-4 text-xs">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-gold-bright">စာတန်း</h4>
            <button type="button" onClick={() => setActiveTool('none')} className="text-stone-400 hover:text-white cursor-pointer">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(['classic', 'rounded', 'cinema'] as SubtitleFontStyle[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => onSubtitleStyleChange({ ...subtitleStyle, fontFamily: f })}
                className={`min-h-[34px] rounded-lg border font-medium capitalize cursor-pointer ${
                  (subtitleStyle.fontFamily || 'classic') === f
                    ? 'border-gold bg-gold text-obsidian font-bold'
                    : 'border-white/15 bg-white/5 text-stone-200'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <span>စာတန်း ပြမယ်</span>
            <input
              type="checkbox"
              checked={subtitleStyle.visible !== false}
              onChange={(e) => onSubtitleStyleChange({ ...subtitleStyle, visible: e.target.checked })}
              className="h-4 w-4 accent-[#d9a441]"
            />
          </div>

          <div>
            <div className="mb-1 flex justify-between">
              <span>စာလုံးအရွယ် · {subtitleStyle.fontSize}</span>
            </div>
            <input
              type="range"
              min={14}
              max={36}
              value={subtitleStyle.fontSize}
              onChange={(e) => onSubtitleStyleChange({ ...subtitleStyle, fontSize: Number(e.target.value) })}
              className="w-full accent-[#d9a441]"
            />
            <div className="mt-1.5 grid grid-cols-4 gap-1.5">
              {[
                { size: 16, label: 'သေး' },
                { size: 22, label: 'လတ်' },
                { size: 28, label: 'ကြီး' },
                { size: 34, label: 'အကြီး' },
              ].map((p) => (
                <button
                  key={p.size}
                  type="button"
                  onClick={() => onSubtitleStyleChange({ ...subtitleStyle, fontSize: p.size })}
                  className={`min-h-[32px] rounded-lg border cursor-pointer ${
                    subtitleStyle.fontSize === p.size
                      ? 'border-gold bg-gold text-obsidian font-bold'
                      : 'border-white/15 bg-white/5'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-stone-300">စာတန်း နေရာချထားမှု (Position)</p>
            <div className="grid grid-cols-3 gap-1.5">
              {([
                { id: 'bottom', label: 'အောက်ဘက်' },
                { id: 'middle', label: 'အလယ်' },
                { id: 'top', label: 'အပေါ်ဘက်' },
              ] as Array<{ id: SubtitlePosition; label: string }>).map((pos) => (
                <button
                  key={pos.id}
                  type="button"
                  onClick={() => onSubtitleStyleChange({ ...subtitleStyle, position: pos.id })}
                  className={`min-h-[34px] rounded-lg border cursor-pointer ${
                    (subtitleStyle.position || 'bottom') === pos.id
                      ? 'border-gold bg-gold text-obsidian font-bold'
                      : 'border-white/15 bg-white/5'
                  }`}
                >
                  {pos.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={subtitleStyle.bold}
                onChange={(e) => onSubtitleStyleChange({ ...subtitleStyle, bold: e.target.checked })}
                className="h-4 w-4 accent-[#d9a441]"
              />
              <span>စာလုံးအထူ</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(subtitleStyle.karaoke)}
                onChange={(e) => onSubtitleStyleChange({ ...subtitleStyle, karaoke: e.target.checked })}
                className="h-4 w-4 accent-[#d9a441]"
              />
              <span className="text-gold-bright font-semibold">Karaoke (စကားလုံးမီးမောင်း)</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {COLOR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => onSubtitleStyleChange({ ...subtitleStyle, textColor: hex })}
                style={{ backgroundColor: hex }}
                className={`h-8 w-8 rounded-full border-2 cursor-pointer ${
                  subtitleStyle.textColor.toLowerCase() === hex.toLowerCase()
                    ? 'border-gold ring-2 ring-gold/60'
                    : 'border-white/25'
                }`}
              />
            ))}
            <input
              type="color"
              value={subtitleStyle.textColor}
              onChange={(e) => onSubtitleStyleChange({ ...subtitleStyle, textColor: e.target.value })}
              className="h-8 w-10 rounded cursor-pointer bg-transparent"
              aria-label="Custom subtitle color"
            />
          </div>
        </div>
      ) : null}

      {activeTool === 'blur' ? (
        <div className="space-y-3 rounded-xl border border-cyan-400/40 bg-[#141a21] p-4 text-xs">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-cyan-300">Sub Cover / Blur (အသေစာတန်း ဖုံးမယ်)</h4>
            <input
              type="checkbox"
              checked={blurRegion.enabled}
              onChange={(e) => setBlurRegion({ ...blurRegion, enabled: e.target.checked })}
              className="h-4 w-4 accent-[#d9a441]"
            />
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {([
              { id: 'feather', label: 'Feather' },
              { id: 'gradient-bar', label: 'Gradient' },
              { id: 'dark-bar', label: 'Dark Bar' },
              { id: 'blur', label: 'Blur' },
            ] as const).map((opt) => {
              const active = (blurRegion.coverStyle || 'feather') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    setBlurRegion({ ...blurRegion, enabled: true, coverStyle: opt.id })
                  }
                  className={`min-h-[32px] rounded-lg border text-[11px] font-bold cursor-pointer ${
                    active
                      ? 'border-cyan-300 bg-cyan-400/20 text-cyan-200'
                      : 'border-white/15 bg-black/30 text-white/70 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span>အပေါ်/အောက် (Y): {blurRegion.y}%</span>
              <input type="range" min={0} max={90} value={blurRegion.y} onChange={(e) => setBlurRegion({ ...blurRegion, y: Number(e.target.value) })} className="w-full accent-[#d9a441]" />
            </label>
            <label className="space-y-1">
              <span>အမြင့်: {blurRegion.height}%</span>
              <input type="range" min={6} max={45} value={blurRegion.height} onChange={(e) => setBlurRegion({ ...blurRegion, height: Number(e.target.value) })} className="w-full accent-[#d9a441]" />
            </label>
            <label className="space-y-1">
              <span>အကျယ်: {blurRegion.width}%</span>
              <input type="range" min={15} max={100} value={blurRegion.width} onChange={(e) => setBlurRegion({ ...blurRegion, width: Number(e.target.value) })} className="w-full accent-[#d9a441]" />
            </label>
            <label className="space-y-1">
              <span>Blur ပြင်းအား: {blurRegion.intensity}px</span>
              <input type="range" min={6} max={28} value={blurRegion.intensity} onChange={(e) => setBlurRegion({ ...blurRegion, intensity: Number(e.target.value) })} className="w-full accent-[#d9a441]" />
            </label>
            <label className="col-span-2 space-y-1">
              <span>အုပ်ထားမှု အထူ (Opacity): {blurRegion.coverOpacity ?? 72}%</span>
              <input
                type="range"
                min={30}
                max={95}
                value={blurRegion.coverOpacity ?? 72}
                onChange={(e) => setBlurRegion({ ...blurRegion, coverOpacity: Number(e.target.value) })}
                className="w-full accent-[#d9a441]"
              />
            </label>
          </div>
        </div>
      ) : null}

      {activeTool === 'logo' ? (
        <div className="space-y-3 rounded-xl border border-gold/40 bg-[#1a1824] p-4 text-xs">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-gold-bright">Logo / Watermark (Anti-Reupload)</h4>
            <input
              type="checkbox"
              checked={watermark.enabled}
              onChange={(e) => onWatermarkChange({ ...watermark, enabled: e.target.checked })}
              className="h-4 w-4 accent-[#d9a441]"
            />
          </div>
          <input
            type="text"
            value={watermark.text}
            onChange={(e) => onWatermarkChange({ ...watermark, text: e.target.value })}
            placeholder="Channel အမည်"
            className="min-h-[38px] w-full rounded-lg border border-white/15 bg-black/40 px-3 text-xs text-white"
          />
          <button
            type="button"
            onClick={() => logoInputRef.current?.click()}
            className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-white/20 bg-white/5 font-semibold text-stone-200 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{watermarkLogoUrl ? 'Logo ပုံ ပြောင်းမယ်' : 'Logo ပုံ တင်မယ်'}</span>
          </button>
          <div>
            <p className="mb-1.5 text-stone-300">Logo ရွေ့လျားမှု (Copyright ကာကွယ်)</p>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
              {([
                { id: 'static', label: 'တစ်နေရာတည်း' },
                { id: 'bounce-corners', label: 'ဘောင်လေးဖက် ပတ်ပြေး' },
                { id: 'wander', label: 'ဗီဒီယို နေရာအနှံ့ ပြေး' },
              ] as Array<{ id: WatermarkMotionMode; label: string }>).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onWatermarkChange({ ...watermark, motionMode: m.id })}
                  className={`min-h-[34px] rounded-lg border px-2 text-[11px] font-semibold cursor-pointer ${
                    (watermark.motionMode || 'static') === m.id
                      ? 'border-gold bg-gold text-obsidian'
                      : 'border-white/15 bg-white/5 text-stone-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {activeTool === 'effect' ? (
        <CopyrightShieldPanel
          value={copyrightEffect}
          onChange={setCopyrightEffect}
          durationSec={partSpan}
          originalVolume={originalVolume}
          hasDubAudio={Boolean(part.dubAudioUrl || lineAudioTracks.length > 0)}
          hasBgm={Boolean(bgm.enabled)}
          hasWatermark={Boolean(watermark.enabled)}
          hasSubtitles={cues.length > 0 && subtitleStyle.visible !== false}
          speed={speed}
        />
      ) : null}

      {activeTool === 'speed' ? (
        <div className="space-y-2 rounded-xl border border-gold/40 bg-[#1a1824] p-4 text-xs">
          <p className="font-bold text-gold-bright">Speed: {speed.toFixed(2)}x</p>
          <input type="range" min={0.5} max={2.0} step={0.05} value={speed} onChange={(e) => onSpeedChange(Number(e.target.value))} className="w-full accent-[#d9a441]" />
        </div>
      ) : null}

      {activeTool === 'canvas' ? (
        <div className="space-y-3 rounded-xl border border-gold/40 bg-[#1a1824] p-4 text-xs">
          <div className="grid grid-cols-4 gap-1.5">
            {(['original', '9:16', '16:9', '1:1'] as AspectPreset[]).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => onCanvasChange({ ...canvas, aspect: a })}
                className={`min-h-[34px] rounded-lg border font-mono cursor-pointer ${
                  canvas.aspect === a ? 'border-gold bg-gold text-obsidian font-bold' : 'border-white/15 bg-white/5'
                }`}
              >
                {a}
              </button>
            ))}
          </div>
          <div className="space-y-2 border-t border-white/10 pt-2.5">
            <label className="flex cursor-pointer items-center justify-between">
              <span className="font-bold text-gold-bright">Dual-Screen Split (အပေါ်/အောက် 9:16)</span>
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
                  onChange={(e) => onCanvasChange({ ...canvas, splitTitle: e.target.value })}
                  placeholder="အောက်ခြေ Title Card စာသား (ဥပမာ - အပိုင်း ၁)"
                  className="w-full rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder:text-stone-400 focus:border-gold focus:outline-none"
                />
                <label className="block space-y-1">
                  <span className="text-[11px] text-stone-300 tabular-nums">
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
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => onCanvasChange({ ...canvas, mirror: !canvas.mirror })}
              className="inline-flex items-center gap-1.5 text-stone-200 cursor-pointer"
            >
              <FlipHorizontal2 className="h-4 w-4 text-gold-bright" aria-hidden="true" />
              <span>Mirror {canvas.mirror ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              onClick={() => onCanvasChange(DEFAULT_CANVAS_SETTINGS)}
              className="text-stone-300 hover:text-white cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>
      ) : null}

      {activeTool === 'crop' ? (
        <div className="space-y-2 rounded-xl border border-gold/40 bg-[#1a1824] p-4 text-xs">
          <p className="font-bold text-gold-bright">Crop / Zoom: {canvas.scalePercent}%</p>
          <input type="range" min={80} max={180} value={canvas.scalePercent} onChange={(e) => onCanvasChange({ ...canvas, scalePercent: Number(e.target.value) })} className="w-full accent-[#d9a441]" />
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={() => onCanvasChange({ ...canvas, fit: 'fill' })} className={`min-h-[34px] rounded-lg border cursor-pointer ${canvas.fit === 'fill' ? 'border-gold bg-gold text-obsidian font-bold' : 'border-white/15 bg-white/5'}`}>Fill</button>
            <button type="button" onClick={() => onCanvasChange({ ...canvas, fit: 'fit' })} className={`min-h-[34px] rounded-lg border cursor-pointer ${canvas.fit === 'fit' ? 'border-gold bg-gold text-obsidian font-bold' : 'border-white/15 bg-white/5'}`}>Fit</button>
          </div>
        </div>
      ) : null}

      {activeTool === 'audio' ? (
        <div className="space-y-3 rounded-xl border border-gold/40 bg-[#1a1824] p-4 text-xs">
          <label className="block space-y-1">
            <span>မူရင်း ဗီဒီယိုအသံ: {originalVolume}%</span>
            <input type="range" min={0} max={100} value={originalVolume} onChange={(e) => setOriginalVolume(Number(e.target.value))} className="w-full accent-[#d9a441]" />
          </label>
          <label className="block space-y-1">
            <span>Dubbing အသံ: {dubVolume}%</span>
            <input type="range" min={0} max={100} value={dubVolume} onChange={(e) => setDubVolume(Number(e.target.value))} className="w-full accent-[#d9a441]" />
          </label>
          <div className="flex items-center justify-between border-t border-white/10 pt-2">
            <span>BGM နောက်ခံတေး</span>
            <input type="checkbox" checked={bgm.enabled} onChange={(e) => onBgmChange({ ...bgm, enabled: e.target.checked })} className="h-4 w-4 accent-[#d9a441]" />
          </div>
          {bgm.enabled ? (
            <div className="space-y-2">
              <label className="block space-y-1">
                <span>BGM Volume: {bgm.volume}%</span>
                <input type="range" min={0} max={100} value={bgm.volume} onChange={(e) => onBgmChange({ ...bgm, volume: Number(e.target.value) })} className="w-full accent-[#d9a441]" />
              </label>
              <button
                type="button"
                onClick={() => bgmInputRef.current?.click()}
                className="inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-white/20 bg-white/5 cursor-pointer"
              >
                <Music className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{bgmFile ? bgmFile.name : 'MP3 နောက်ခံတေး ရွေးမယ် (မရွေးပါက Built-in)'}</span>
              </button>
            </div>
          ) : null}

          <div className="space-y-2 border-t border-white/10 pt-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gold-bright">A/V Sync Lock (ကွက်တိစနစ်)</span>
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-300">
                CFR Locked ✓
              </span>
            </div>
            <div className="space-y-2 rounded-lg border border-white/10 bg-black/30 p-2.5">
              <div>
                <div className="mb-1 flex items-center justify-between text-[10.5px]">
                  <span className="text-stone-200">Audio Offset (စော/နောက်)</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-gold-bright tabular-nums">
                      {audioOffsetMs > 0 ? `+${audioOffsetMs}ms` : `${audioOffsetMs}ms`}
                    </span>
                    {audioOffsetMs !== 0 ? (
                      <button
                        type="button"
                        onClick={() => setAudioOffsetMs(0)}
                        className="rounded border border-white/20 px-1 text-[9.5px] text-stone-300 cursor-pointer"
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
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-2 text-[10.5px] text-stone-200">
                <span>Auto-Fit Dub (ဗီဒီယိုအရှည်နဲ့ ကွက်တိညှိ)</span>
                <input
                  type="checkbox"
                  checked={autoFitDub}
                  onChange={(e) => setAutoFitDub(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#d9a441]"
                />
              </label>
            </div>
          </div>

          <div className="space-y-2 border-t border-white/10 pt-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gold-bright">Voice Tone (FFmpeg)</span>
              <span className="text-[10px] text-stone-400">Dubbing အသံပြင်ဆင်မှု</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {VOICE_TONE_PRESETS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setVoiceTone(t.id)}
                  className={`rounded-lg border px-2.5 py-1.5 text-left cursor-pointer ${
                    voiceTone === t.id
                      ? 'border-gold bg-gold/20 text-gold-bright font-bold'
                      : 'border-white/15 bg-white/5 text-stone-200'
                  }`}
                >
                  <p className="text-[11px]">{t.label}</p>
                  <p className="text-[9.5px] opacity-75">{t.hint}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 border-t border-white/10 pt-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-gold-bright">Cinema SFX Pack</span>
              {sfxPreset !== 'none' ? (
                <button
                  type="button"
                  onClick={() => setSfxPreset('none')}
                  className="text-[10px] text-stone-400 hover:text-white cursor-pointer"
                >
                  ဖြုတ်မယ်
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {SFX_PRESETS.map((s) => {
                const active = sfxPreset === s.id;
                return (
                  <div
                    key={s.id}
                    className={`rounded-lg border p-1.5 ${
                      active ? 'border-gold bg-gold/20' : 'border-white/15 bg-white/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSfxPreset(active ? 'none' : s.id)}
                      className="w-full text-left cursor-pointer"
                    >
                      <p className="text-[11px] font-bold text-stone-100">{s.label}</p>
                      <p className="text-[9px] text-stone-400">{s.hint}</p>
                    </button>
                    <div className="mt-1 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => previewSfxSound(s.id, sfxVolume)}
                        className="inline-flex h-5 flex-1 items-center justify-center gap-1 rounded bg-white/10 text-[9.5px] text-white hover:bg-gold hover:text-obsidian cursor-pointer"
                      >
                        <Play className="h-2.5 w-2.5" aria-hidden="true" />
                        Play
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerSfxDownload(s.id)}
                        title={`${s.label} .wav`}
                        className="inline-flex h-5 w-5 items-center justify-center rounded bg-white/10 text-white hover:bg-gold hover:text-obsidian cursor-pointer"
                      >
                        <Download className="h-2.5 w-2.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {sfxPreset !== 'none' ? (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="block space-y-1">
                  <span className="text-[10.5px] text-stone-300">အချိန် (sec)</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(10, Math.floor(partSpan || 600))}
                    step={0.5}
                    value={sfxAtSec}
                    onChange={(e) => setSfxAtSec(Math.max(0, Number(e.target.value) || 0))}
                    className="h-7 w-full rounded border border-white/20 bg-black/40 px-2 font-mono text-xs text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[10.5px] text-stone-300">SFX Volume: {sfxVolume}%</span>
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
        </div>
      ) : null}

      {activeTool === 'hook' ? (
        <div className="space-y-3 rounded-xl border border-gold/40 bg-[#1a1824] p-4 text-xs">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-gold-bright">AI Opening Hook</h4>
            <button type="button" onClick={handleGenerateAiHook} disabled={hookBusy} className="inline-flex items-center gap-1 rounded-lg bg-gold px-3 py-1.5 font-bold text-obsidian disabled:opacity-50 cursor-pointer">
              {hookBusy ? <Loader2 className="h-3 w-3 animate-subtle-spin" aria-hidden="true" /> : <Sparkles className="h-3 w-3" aria-hidden="true" />}
              <span>Hook ထုတ်မယ်</span>
            </button>
          </div>
          {hookError ? <p className="text-red-300">{hookError}</p> : null}
          {hookResult ? (
            <div className="space-y-2">
              {[hookResult.hook, ...hookResult.alternatives].slice(0, 4).map((h, i) => (
                <div key={i} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/40 p-2.5">
                  <span className="myanmar-prose leading-relaxed text-stone-100">{h}</span>
                  <button
                    type="button"
                    onClick={() => handleInsertHookAsFirstCue(h)}
                    className="shrink-0 rounded-lg bg-gold px-2.5 py-1 text-[10px] font-bold text-obsidian cursor-pointer"
                  >
                    ထည့်မယ်
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-stone-400">အဖွင့် ၃ စက္ကန့်အတွင်း ပရိသတ် ဆွဲဆောင်နိုင်မယ့် မြန်မာ Hook စာကြောင်းကို AI နဲ့ ဖန်တီးပါ။</p>
          )}
        </div>
      ) : null}

      {notice ? (
        <p className="rounded-lg bg-gold/15 px-3 py-2 text-xs font-medium text-gold-bright">
          {notice}
        </p>
      ) : null}

      {/* Dual-Track Timeline matching IMG_20261225_181431_390 */}
      <div className="space-y-2 rounded-xl border border-white/10 bg-black/60 p-3">
        <div className="flex items-center justify-between text-[10px] text-stone-400 font-mono tabular-nums">
          <span>Video · {segments.filter((s) => !s.deleted).length} clips</span>
          <span>{formatPreciseTime(currentTime)}</span>
        </div>

        {/* Scrubber bar */}
        <input
          type="range"
          min={0}
          max={partSpan}
          step={0.1}
          value={currentTime}
          onChange={(e) => seekToRel(Number(e.target.value))}
          aria-label="Timeline playhead"
          className="w-full accent-[#d9a441]"
        />

        {/* Video 1 Track */}
        <div className="flex h-10 w-full gap-1 overflow-hidden rounded-lg bg-white/5 p-0.5">
          {segments.map((seg, i) => {
            const wPct = Math.max(4, ((seg.endSec - seg.startSec) / partSpan) * 100);
            const selected = selectedSegId === seg.id;
            return (
              <button
                key={seg.id}
                type="button"
                style={{ width: `${wPct}%` }}
                onClick={() => {
                  setSelectedSegId(seg.id);
                  seekToRel(seg.startSec);
                }}
                className={`flex h-full items-center justify-center rounded text-[10px] font-bold transition-colors cursor-pointer ${
                  seg.deleted
                    ? 'border border-dashed border-red-400/60 bg-red-950/50 text-red-300 line-through'
                    : selected
                      ? 'border-2 border-gold bg-stone-700 text-gold-bright'
                      : 'bg-stone-800 text-stone-200 hover:bg-stone-700'
                }`}
              >
                {seg.deleted ? 'Deleted' : `Clip ${i + 1}`}
              </button>
            );
          })}
        </div>

        {/* Voice Green Track */}
        <div
          className={`flex h-6 w-full items-center rounded-md px-2 text-[10px] font-semibold ${
            part.dubAudioUrl || lineAudioTracks.length > 0
              ? 'bg-emerald-600/80 text-white'
              : 'bg-white/10 text-stone-400'
          }`}
        >
          {part.dubAudioUrl
            ? `Voice · ${part.dubVoiceName || 'Edge TTS'}`
            : lineAudioTracks.length > 0
              ? `Voice · ${lineAudioTracks.length} lines`
              : 'Voice (မထည့်ရသေး)'}
        </div>

        {/* Purple Subtitle Chips Track */}
        {cues.length > 0 ? (
          <div className="flex gap-1 overflow-x-auto pb-1">
            {cues.slice(0, 24).map((cue) => {
              const active = activeCue?.index === cue.index;
              return (
                <button
                  key={cue.index}
                  type="button"
                  onClick={() => seekToRel(cue.startSec)}
                  className={`max-w-[140px] shrink-0 truncate rounded-md px-2 py-1 text-[10px] font-medium cursor-pointer ${
                    active ? 'bg-violet-500 text-white ring-1 ring-gold' : 'bg-violet-900/70 text-violet-100'
                  }`}
                >
                  {cue.text}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Export Resolution Sheet Modal matching IMG_20261225_181431_617 */}
      {showExportSheet ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-gold/40 bg-[#181622] p-5 text-white shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-base font-bold text-gold-bright">Export ထုတ်မယ်</h4>
                <p className="text-xs text-stone-300 tabular-nums">
                  {formatDisplayDuration(partSpan)} · {canvas.aspect}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExportSheet(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-300 hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!ffmpegReady}
                  onClick={() => setExportEngine('ffmpeg')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-bold cursor-pointer disabled:opacity-45 ${
                    exportEngine === 'ffmpeg' && ffmpegReady
                      ? 'border-gold bg-gold/20 text-gold-bright'
                      : 'border-white/15 bg-white/5 text-stone-300 hover:bg-white/10'
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Turbo FFmpeg (.mp4)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExportEngine('browser')}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-bold cursor-pointer ${
                    exportEngine === 'browser' || !ffmpegReady
                      ? 'border-gold bg-gold/20 text-gold-bright'
                      : 'border-white/15 bg-white/5 text-stone-300 hover:bg-white/10'
                  }`}
                >
                  <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Browser (1×)</span>
                </button>
              </div>
              {exportEngine === 'ffmpeg' && turboBlockedReason ? (
                <p className="rounded-lg border border-amber-400/25 bg-amber-950/35 px-3 py-1.5 text-[11px] leading-relaxed text-amber-200">
                  {turboBlockedReason}
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              {RESOLUTION_OPTIONS.map((opt) => {
                const est = getExportEstimate(Math.max(10, partSpan), opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setExportResolution(opt.id)}
                    className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left cursor-pointer ${
                      exportResolution === opt.id
                        ? 'border-gold bg-gold/15'
                        : 'border-white/15 bg-white/5 hover:bg-white/10'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-bold text-white">{opt.label}</p>
                      <p className="text-[11px] text-stone-300">
                        {opt.hint} · <span className="font-mono text-gold-bright tabular-nums">{est.videoMbps} Mbps · ~{est.estMb} MB</span>
                      </p>
                    </div>
                    {exportResolution === opt.id ? (
                      <Check className="h-4 w-4 shrink-0 text-gold-bright" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={handleStartExport}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
              >
                {willUseTurboFfmpeg ? (
                  <Zap className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {willUseTurboFfmpeg
                    ? `Turbo MP4 ထုတ်မယ် (${exportResolution})`
                    : `Video ထုတ်မယ် (${exportResolution})`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSaveEdits();
                  setShowExportSheet(false);
                }}
                className="min-h-[42px] w-full rounded-xl border border-white/20 bg-white/5 text-xs font-semibold text-stone-200 hover:bg-white/10 cursor-pointer"
              >
                ပြင်ဆင်ချက်ပဲ သိမ်းမယ်
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
