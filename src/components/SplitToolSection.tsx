import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Flame,
  FlipHorizontal2,
  Gauge,
  LayoutTemplate,
  Loader2,
  Palette,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { buildSplitParts, detectPeakClips } from '../lib/audio';
import {
  formatDisplayDuration,
  subtitleBgClass,
  subtitleTextShadow,
} from '../lib/srt';
import { SubtitleStylePanel } from './SubtitleStylePanel';
import type {
  AspectPreset,
  CanvasSettings,
  SubtitleStyleConfig,
  VideoPart,
} from '../types/recap';
import { DEFAULT_CANVAS_SETTINGS } from '../types/recap';

interface SplitToolSectionProps {
  file: File | null;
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
  isProcessing: boolean;
  isBatchRunning: boolean;
  batchStatusText: string;
  onBatchRecapAll: () => void;
  onStopBatch: () => void;
  onRecapPart: (part: VideoPart) => void;
  onOpenManualAi: () => void;
}

const CHUNK_OPTIONS = [1, 2, 3, 5, 10, 15, 20, 30];
const SCALE_PRESETS = [50, 75, 100, 150, 200];
const SPEED_PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0];
const LARGE_FILE_WARN_BYTES = 180 * 1024 * 1024;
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
  { id: '16:9', label: '16:9' },
  { id: '1:1', label: '1:1' },
];

export function SplitToolSection({
  file,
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
  isProcessing,
  isBatchRunning,
  batchStatusText,
  onBatchRecapAll,
  onStopBatch,
  onRecapPart,
  onOpenManualAi,
}: SplitToolSectionProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [playingPartId, setPlayingPartId] = useState<string | null>(null);
  const [isFindingPeaks, setIsFindingPeaks] = useState(false);
  const [peakNote, setPeakNote] = useState('');
  const [openTool, setOpenTool] = useState<'none' | 'canvas' | 'speed' | 'style'>('none');

  const isAudioFile = file
    ? file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(file.name)
    : false;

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
      const clipLen = durationSec > 300 ? 90 : durationSec > 120 ? 60 : Math.min(45, durationSec);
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

  if (!file) {
    return (
      <section
        id="split-tool"
        aria-labelledby="split-heading"
        className="scroll-mt-20 rounded-2xl border border-line bg-surface p-5 sm:p-6 shadow-[0_1px_2px_rgba(18,17,15,0.04)]"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-gold-ink">
            <Scissors className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 id="split-heading" className="text-base font-bold text-ink sm:text-lg">
              အပိုင်းများ (အပိုင်းခွဲ Tool)
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-muted">
              ဗီဒီယိုဖိုင် တင်လိုက်ပါက ၄ နာရီအထိ ၁/၂/၃/၅/၁၀/၁၅/၂၀/၃၀ မိနစ်စီ အပိုင်းခွဲခြင်း၊ AI PeakCut ရှာခြင်း၊ Canvas၊ Speed နှင့် စာလုံးအရောင် စိတ်ကြိုက်ပြောင်းခြင်းများ ဤနေရာတွင် ပွင့်လာပါမည်။
            </p>
          </div>
        </div>
      </section>
    );
  }

  const effectiveSpeedDuration = durationSec > 0 ? durationSec / speed : 0;
  const aspectClass =
    canvas.aspect === '9:16'
      ? 'aspect-[9/16] max-h-80 mx-auto'
      : canvas.aspect === '16:9'
        ? 'aspect-video'
        : canvas.aspect === '1:1'
          ? 'aspect-square max-h-72 mx-auto'
          : 'aspect-video';

  const bgStyle =
    canvas.background === 'blur'
      ? { backgroundColor: '#12110f' }
      : { backgroundColor: canvas.background };

  const completedCount = parts.filter((p) => (p.pastedScript || '').trim().length > 0).length;

  return (
    <section
      id="split-tool"
      aria-labelledby="split-heading"
      className="scroll-mt-20 rounded-2xl border border-line bg-surface p-5 sm:p-6 shadow-[0_1px_2px_rgba(18,17,15,0.04)]"
    >
      {/* File summary header */}
      <div className="mb-4 flex items-start justify-between gap-3 border-b border-line pb-4">
        <div className="min-w-0 flex-1">
          <h2 id="split-heading" className="text-base font-bold text-ink sm:text-lg">
            အပိုင်းများ
          </h2>
          <p className="mt-1 truncate text-sm font-medium text-ink">{file.name}</p>
          <p className="mt-0.5 text-xs text-ink-secondary tabular-nums">
            ကြာချိန် {durationSec > 0 ? formatDisplayDuration(durationSec) : 'စစ်ဆေးနေသည်...'}
            {speed !== 1 && durationSec > 0 ? (
              <span> · Speed {speed.toFixed(2)}x → {formatDisplayDuration(effectiveSpeedDuration)}</span>
            ) : null}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOpenTool(openTool === 'style' ? 'none' : 'style')}
            className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              openTool === 'style'
                ? 'border-gold bg-obsidian text-gold-bright'
                : 'border-line-strong bg-transparent text-ink hover:bg-surface-muted'
            }`}
          >
            <Palette className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
            <span>စာလုံးအရောင်</span>
          </button>

          <button
            type="button"
            onClick={() => setOpenTool(openTool === 'canvas' ? 'none' : 'canvas')}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-line-strong bg-transparent px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted whitespace-nowrap cursor-pointer"
          >
            <LayoutTemplate className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
            <span>Canvas</span>
          </button>
        </div>
      </div>

      {/* Large file notice (> 180 MB) */}
      {file.size > LARGE_FILE_WARN_BYTES ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-gold/40 bg-gold-tint px-3.5 py-2.5 text-xs leading-relaxed text-ink">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
          <span>
            ဖိုင်အရွယ်အစား ၁၈၀ MB ထက်ကြီးနေသဖြင့် ဖုန်း/ဘရောက်ဇာ မလေးစေရန် <strong>SRT Studio (၄ နာရီအထိ ဘာသာပြန်)</strong> သို့မဟုတ် <strong>Manual AI</strong> ဖြင့် ဆက်လုပ်ရန် အကြံပြုပါသည်။
          </span>
        </div>
      ) : null}

      {/* Live Video Preview with Canvas & Speed */}
      {previewUrl && !isAudioFile ? (
        <div className="mb-4">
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

            {/* Live Subtitle Color Preview Overlay */}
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
                  ? `${parts.find((p) => p.id === playingPartId)?.label ?? 'စာတန်းထိုး'} · နမူနာ စာသား`
                  : 'မြန်မာ စာတန်းထိုး အရောင် နမူနာ'}
              </span>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setOpenTool(openTool === 'canvas' ? 'none' : 'canvas')}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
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
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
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
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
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

      {/* Canvas Tool Panel (IMG 3 & IMG 6) */}
      {openTool === 'canvas' ? (
        <div className="mb-5 rounded-xl border border-gold/40 bg-obsidian p-4 text-stone-100">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-gold-bright">Canvas</h3>
            <button
              type="button"
              onClick={() => setOpenTool('none')}
              aria-label="Canvas ပိတ်မယ်"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-300 hover:bg-white/10 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <p className="mb-1.5 text-stone-300">ဗီဒီယို အချိုး</p>
              <div className="grid grid-cols-4 gap-1.5">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onCanvasChange({ ...canvas, aspect: opt.id })}
                    className={`min-h-[36px] rounded-lg border px-2 font-mono font-medium transition-colors cursor-pointer ${
                      canvas.aspect === opt.id
                        ? 'border-gold bg-gold text-obsidian'
                        : 'border-white/15 bg-white/5 text-stone-200 hover:bg-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-stone-300">ပုံဖြည့်ပုံ</p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onCanvasChange({ ...canvas, fit: 'fill' })}
                  className={`min-h-[38px] rounded-lg border px-3 font-medium cursor-pointer ${
                    canvas.fit === 'fill'
                      ? 'border-gold bg-gold/20 text-gold-bright'
                      : 'border-white/15 bg-white/5 text-stone-200 hover:bg-white/10'
                  }`}
                >
                  Fill · ဘောင်ဖြည့်မယ်
                </button>
                <button
                  type="button"
                  onClick={() => onCanvasChange({ ...canvas, fit: 'fit' })}
                  className={`min-h-[38px] rounded-lg border px-3 font-medium cursor-pointer ${
                    canvas.fit === 'fit'
                      ? 'border-gold bg-gold/20 text-gold-bright'
                      : 'border-white/15 bg-white/5 text-stone-200 hover:bg-white/10'
                  }`}
                >
                  Fit · အပြည့်ပြမယ်
                </button>
              </div>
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
                    className={`min-h-[32px] rounded-lg border font-mono text-[11px] tabular-nums cursor-pointer ${
                      canvas.scalePercent === pct
                        ? 'border-gold bg-gold text-obsidian font-semibold'
                        : 'border-white/15 bg-white/5 text-stone-200 hover:bg-white/10'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-stone-300">နောက်ခံ (Fit / Crop ကျန်တဲ့နေရာ)</p>
              <div className="grid grid-cols-5 gap-2">
                {BG_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onCanvasChange({ ...canvas, background: c.id })}
                    style={{ background: c.swatch }}
                    title={c.label}
                    aria-label={`နောက်ခံ ${c.label}`}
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
            </div>

            <div className="flex items-center justify-between border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={() => onCanvasChange({ ...canvas, mirror: !canvas.mirror })}
                className="inline-flex min-h-[38px] items-center gap-2 text-stone-200 cursor-pointer"
              >
                <FlipHorizontal2 className="h-4 w-4 text-gold-bright" aria-hidden="true" />
                <span>Mirror</span>
                <span
                  className={`ml-2 inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                    canvas.mirror ? 'bg-gold justify-end' : 'bg-white/20 justify-start'
                  }`}
                >
                  <span className="h-4 w-4 rounded-full bg-white shadow-xs" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => onCanvasChange(DEFAULT_CANVAS_SETTINGS)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/15 px-3 text-stone-300 hover:bg-white/10 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>ပြန်စမယ်</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setOpenTool('none')}
              className="min-h-[42px] w-full rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
            >
              သိမ်းမယ်
            </button>
          </div>
        </div>
      ) : null}

      {/* Speed Tool Panel (IMG 9) */}
      {openTool === 'speed' ? (
        <div className="mb-5 rounded-xl border border-gold/40 bg-obsidian p-4 text-stone-100">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold text-gold-bright">Speed (အမြန်နှုန်း)</h3>
            <button
              type="button"
              onClick={() => setOpenTool('none')}
              aria-label="Speed ပိတ်မယ်"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-stone-300 hover:bg-white/10 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <p className="mb-3 text-xs leading-relaxed text-stone-300">
            Video Preview နှင့် ထုတ်ယူမည့် .srt စာတန်းထိုး အချိန်အားလုံးကို တစ်ပြိုင်နက် အမြန်နှုန်း ပြောင်းပေးပါမည်။
          </p>

          <p className="mb-2 font-mono text-xs font-semibold text-gold-bright tabular-nums">
            Global Speed: {speed.toFixed(2)}x
            {durationSec > 0 ? ` · ${formatDisplayDuration(effectiveSpeedDuration)}` : ''}
          </p>

          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={speed}
            onChange={(e) => onSpeedChange(Number(e.target.value))}
            className="w-full accent-[#d9a441]"
          />

          <div className="mt-2.5 grid grid-cols-4 gap-1.5 sm:grid-cols-7">
            {SPEED_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onSpeedChange(preset)}
                className={`min-h-[34px] rounded-lg border font-mono text-xs tabular-nums cursor-pointer ${
                  Math.abs(speed - preset) < 0.01
                    ? 'border-gold bg-gold text-obsidian font-semibold'
                    : 'border-white/15 bg-white/5 text-stone-200 hover:bg-white/10'
                }`}
              >
                {preset}x
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setOpenTool('none')}
            className="mt-4 min-h-[42px] w-full rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
          >
            သိမ်းမယ်
          </button>
        </div>
      ) : null}

      {/* Subtitle Color & Style Panel */}
      {openTool === 'style' ? (
        <div className="mb-5">
          <SubtitleStylePanel
            style={subtitleStyle}
            onChange={onSubtitleStyleChange}
            sampleText={
              playingPartId
                ? `${parts.find((p) => p.id === playingPartId)?.label ?? 'စာတန်းထိုး'} · မြန်မာ Recap နမူနာ`
                : 'မြန်မာ Recap စာတန်းထိုး နမူနာ စာသားပါ'
            }
            onClose={() => setOpenTool('none')}
            variant="dark"
          />
        </div>
      ) : null}

      {/* AI PeakCut Clips card (IMG 5) */}
      <div className="mb-5 rounded-xl border border-line bg-canvas/70 p-4">
        <div className="flex items-center gap-2 text-sm font-bold text-ink">
          <Flame className="h-4 w-4 text-gold-ink" aria-hidden="true" />
          <span>AI PeakCut Clips (အကောင်းဆုံးအပိုင်းများ)</span>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
          ဗီဒီယိုထဲက အသံကျယ်လောင်မှု၊ စကားပြောသံနှင့် အကောင်းဆုံးအခိုက်အတန့် (Clips) တွေကို စက်ထဲမှာပဲ အလိုအလျောက် ရွေးထုတ်ပေးပါမည်။
        </p>
        <button
          type="button"
          disabled={isFindingPeaks || durationSec <= 0 || isProcessing}
          onClick={handleFindPeaks}
          className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-obsidian px-4 py-2.5 text-sm font-semibold text-gold-bright transition-colors hover:bg-obsidian-soft disabled:opacity-50 cursor-pointer"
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
          <p className="mt-2 text-xs font-medium text-gold-ink">{peakNote}</p>
        ) : null}
      </div>

      {/* Duration Split Grid (4-hour ready) */}
      <div>
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-ink">
            အပိုင်းတစ်ခု ဘယ်လောက်ကြာမလဲ
          </h3>
          <span className="text-[11px] font-medium text-ink-muted tabular-nums">
            ၄ နာရီအထိ ခွဲနိုင်သည်
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {CHUNK_OPTIONS.map((mins) => {
            const count =
              durationSec > 0
                ? Math.max(1, Math.ceil(Math.min(durationSec, 4 * 3600) / (mins * 60)))
                : 0;
            const isSelected = activeChunkMinutes === mins;
            return (
              <button
                key={mins}
                type="button"
                disabled={durationSec <= 0 || isProcessing || isBatchRunning}
                onClick={() => handleSelectChunk(mins)}
                className={`min-h-[44px] rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors tabular-nums cursor-pointer disabled:opacity-50 ${
                  isSelected
                    ? 'border-gold bg-gold text-obsidian shadow-xs'
                    : 'border-line-strong bg-surface text-ink hover:border-gold hover:bg-gold-tint'
                }`}
              >
                {mins} မိနစ် {count > 0 ? `· ${count} ပိုင်း` : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Parts List */}
      {parts.length > 0 ? (
        <div className="mt-5 border-t border-line pt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-ink tabular-nums">
              ခွဲထုတ်ထားသော အပိုင်းများ ({parts.length} ပိုင်း)
            </h3>
            {completedCount > 0 ? (
              <span className="text-xs font-medium text-gold-ink tabular-nums">
                ပြီးစီး {completedCount} / {parts.length}
              </span>
            ) : null}
          </div>

          <ul className="max-h-80 divide-y divide-line overflow-y-auto pr-1">
            {parts.map((part) => {
              const hasScript = (part.pastedScript || '').trim().length > 0;
              const isPlaying = playingPartId === part.id;

              return (
                <li
                  key={part.id}
                  className="flex items-center justify-between gap-2 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {hasScript ? (
                        <Check className="h-3.5 w-3.5 shrink-0 text-gold-ink" aria-hidden="true" />
                      ) : null}
                      <p className="truncate text-sm font-semibold text-ink">
                        {part.label}
                      </p>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-ink-secondary tabular-nums">
                      {formatDisplayDuration(part.startSec)} → {formatDisplayDuration(part.endSec)}
                      {part.peakScore ? ` · Peak ${part.peakScore}%` : ''}
                      {hasScript ? ' · ပြီးစီး' : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isAudioFile && previewUrl ? (
                      <button
                        type="button"
                        onClick={() => handleTogglePlayPart(part)}
                        aria-label={isPlaying ? 'ရပ်မယ်' : `${part.label} ကြည့်မယ်`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line-strong text-ink hover:bg-surface-muted cursor-pointer"
                      >
                        {isPlaying ? (
                          <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    ) : null}

                    <button
                      type="button"
                      disabled={isProcessing || isBatchRunning}
                      onClick={() => onRecapPart(part)}
                      title="ဤအပိုင်းကို Auto Recap လုပ်မယ် (၃ မိနစ်ထက်ရှည်ပါက အလိုအလျောက် ခွဲပြန်ပေးပါမည်)"
                      className="inline-flex min-h-[36px] items-center rounded-lg bg-gold px-3 py-1.5 text-xs font-semibold text-obsidian hover:bg-gold-bright disabled:opacity-45 whitespace-nowrap cursor-pointer"
                    >
                      {hasScript ? 'ပြန်လုပ်' : 'Recap'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Batch Auto-Translate All Parts (up to 4 hours) */}
          <div className="mt-4 space-y-2.5">
            {isBatchRunning ? (
              <div className="rounded-xl border border-gold bg-gold-tint p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-ink">
                    <Loader2 className="h-4 w-4 shrink-0 animate-subtle-spin text-gold-ink" aria-hidden="true" />
                    <span className="truncate">{batchStatusText || 'အပိုင်းအားလုံး ဆက်တိုက် ဘာသာပြန်နေပါသည်...'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onStopBatch}
                    className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-line-strong bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer"
                  >
                    <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                    <span>ရပ်မယ်</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={isProcessing || file.size > LARGE_FILE_WARN_BYTES}
                onClick={onBatchRecapAll}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-obsidian transition-colors hover:bg-gold-bright disabled:opacity-50 cursor-pointer"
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
              onClick={onOpenManualAi}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-obsidian px-4 py-2.5 text-sm font-bold text-gold-bright transition-colors hover:bg-obsidian-soft disabled:opacity-50 cursor-pointer"
            >
              <span>Manual AI ဖြင့် အပိုင်းလိုက် ({parts.length} ပိုင်း) ဆက်လုပ်မယ်</span>
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
