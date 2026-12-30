import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Mic,
  Music,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Subtitles,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  createAmbientBgmController,
  exportBurnedVideo,
} from '../lib/exportVideo';
import type { AmbientBgmController } from '../lib/exportVideo';
import {
  buildSrtContent,
  formatDisplayDuration,
  subtitleBgClass,
  subtitleTextShadow,
  triggerAssDownload,
  triggerSrtDownload,
} from '../lib/srt';
import { RECAP_STYLE_OPTIONS } from '../types/recap';
import type {
  BgmConfig,
  CanvasSettings,
  RecapResult,
  RecapStylePreset,
  SubtitleStyleConfig,
  TargetLanguage,
  VideoPart,
  WatermarkConfig,
  WatermarkPosition,
} from '../types/recap';

export interface RecapToRecapRunOptions {
  part: VideoPart;
  targetLang: TargetLanguage;
  voiceId: string;
  voiceLabel: string;
  copyrightProtect: boolean;
  stylePreset: RecapStylePreset;
  glossary: string;
}

interface RecapToRecapWizardProps {
  file: File | null;
  videoTitle: string;
  part: VideoPart;
  totalParts: number;
  subtitleStyle: SubtitleStyleConfig;
  canvas: CanvasSettings;
  speed: number;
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
  initialMode?: 'wizard' | 'done';
  onBack: () => void;
  onOpenManualAi: (part: VideoPart) => void;
  onRunRecapForWizard: (
    opts: RecapToRecapRunOptions,
    onProgress: (percent: number, message: string, stageIdx: number) => void,
    signal: AbortSignal
  ) => Promise<{
    recap: RecapResult;
    audioUrl: string;
    audioMime: string;
  }>;
  onViewInResult: (recap: RecapResult) => void;
  onApplyCopyrightCanvas: () => void;
}

const LANGUAGE_OPTIONS: Array<{ id: TargetLanguage; label: string; sample: string }> = [
  { id: 'my', label: 'မြန်မာ (MM)', sample: 'မင်္ဂလာပါ၊ ဒီဗီဒီယိုရဲ့ အနှစ်ချုပ်ကို ရှင်းပြပေးသွားပါမယ်။' },
  { id: 'en', label: 'English (EN)', sample: 'Welcome back, here is a quick recap of this part.' },
  { id: 'th', label: 'ไทย (TH)', sample: 'สวัสดีครับ นี่คือสรุปเนื้อหาของช่วงนี้ครับ' },
  { id: 'zh', label: '中文 (ZH)', sample: '大家好，接下来为您带来这一段的精彩解说。' },
];

const VOICE_OPTIONS: Array<{ id: string; label: string; lang: TargetLanguage }> = [
  { id: 'my-MM-ThihaNeural', label: 'သီဟ (အမျိုးသား · Edge TTS)', lang: 'my' },
  { id: 'my-MM-NilarNeural', label: 'နီလာ (အမျိုးသမီး · Edge TTS)', lang: 'my' },
  { id: 'dual-mm', label: 'သီဟ + နီလာ တွဲဖက် (Multi-Speaker)', lang: 'my' },
  { id: 'en-US-AndrewNeural', label: 'Andrew (EN · Edge TTS)', lang: 'en' },
  { id: 'en-US-AvaNeural', label: 'Ava (EN · Edge TTS)', lang: 'en' },
  { id: 'th-TH-NiwatNeural', label: 'Niwat (TH · Edge TTS)', lang: 'th' },
  { id: 'zh-CN-YunxiNeural', label: 'Yunxi (ZH · Edge TTS)', lang: 'zh' },
];

const WATERMARK_POSITIONS: Array<{ id: WatermarkPosition; label: string }> = [
  { id: 'top-left', label: 'ဘယ်အပေါ်' },
  { id: 'top-right', label: 'ညာအပေါ်' },
  { id: 'bottom-left', label: 'ဘယ်အောက်' },
  { id: 'bottom-right', label: 'ညာအောက်' },
];

const CHECKLIST_STEPS = [
  'ဗီဒီယိုဖိုင် ဖွင့်လို့ရမရ စစ်ဆေးခြင်း',
  'အသံခွဲထုတ်ပြီး စာသားပြောင်းခြင်း',
  'Recap ဇာတ်ညွှန်း နှင့် စာတန်းထိုး ဖန်တီးခြင်း',
  'Edge TTS အသံထုတ်ခြင်း',
];

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function watermarkCornerClass(pos: WatermarkPosition): string {
  if (pos === 'top-left') return 'top-2.5 left-2.5';
  if (pos === 'bottom-left') return 'bottom-12 left-2.5';
  if (pos === 'bottom-right') return 'bottom-12 right-2.5';
  return 'top-2.5 right-2.5';
}

export function RecapToRecapWizard({
  file,
  videoTitle,
  part,
  totalParts,
  subtitleStyle,
  canvas,
  speed,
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
  initialMode = 'wizard',
  onBack,
  onOpenManualAi,
  onRunRecapForWizard,
  onViewInResult,
  onApplyCopyrightCanvas,
}: RecapToRecapWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [phase, setPhase] = useState<'wizard' | 'processing' | 'done'>(
    initialMode === 'done' && part.pastedScript ? 'done' : 'wizard'
  );
  const [targetLang, setTargetLang] = useState<TargetLanguage>(part.targetLang || 'my');
  const [voiceId, setVoiceId] = useState<string>('my-MM-ThihaNeural');
  const [copyrightProtect, setCopyrightProtect] = useState<boolean>(
    Boolean(part.copyrightProtect)
  );
  const [manualAi, setManualAi] = useState<boolean>(false);

  // Sample voice preview state
  const [isTestingVoice, setIsTestingVoice] = useState(false);
  const [sampleError, setSampleError] = useState('');
  const sampleAudioRef = useRef<HTMLAudioElement | null>(null);
  const sampleUrlRef = useRef<string>('');

  // File pickers for local BGM & Watermark logo
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Processing state
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [runError, setRunError] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  // Done state
  const [doneRecap, setDoneRecap] = useState<RecapResult | null>(() => {
    if (initialMode === 'done' && part.pastedScript) {
      const cues = part.srtCues || [];
      return {
        title: part.title || `${videoTitle} · ${part.label}`,
        paragraphs: part.pastedScript
          .split(/\n{2,}/)
          .map((s) => s.trim())
          .filter(Boolean),
        transcript: part.transcript || '',
        detectedLanguage: '',
        durationSec: Math.round(part.endSec - part.startSec),
        srtCues: cues,
        srtContent: cues.length > 0 ? buildSrtContent(cues) : '',
        sourceLabel: `${videoTitle} · ${part.label}`,
      };
    }
    return null;
  });
  const [doneAudioUrl, setDoneAudioUrl] = useState<string>(part.dubAudioUrl || '');
  const [doneAudioMime, setDoneAudioMime] = useState<string>(part.dubAudioMime || 'audio/mpeg');
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const [bgmPreviewUrl, setBgmPreviewUrl] = useState('');
  const [isSyncedPlaying, setIsSyncedPlaying] = useState(false);
  const [activeCueText, setActiveCueText] = useState('');
  const [copied, setCopied] = useState(false);

  // Real Burned-in Video Export state
  const [isExporting, setIsExporting] = useState(false);
  const [exportPercent, setExportPercent] = useState(0);
  const [exportMsg, setExportMsg] = useState('');
  const [exportError, setExportError] = useState('');
  const exportAbortRef = useRef<AbortController | null>(null);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const dubAudioRef = useRef<HTMLAudioElement | null>(null);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const builtInBgmRef = useRef<AmbientBgmController | null>(null);

  useEffect(() => {
    if (!file || file.type.startsWith('audio/')) {
      setVideoPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(file);
    setVideoPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    if (!bgmFile) {
      setBgmPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(bgmFile);
    setBgmPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [bgmFile]);

  useEffect(() => {
    return () => {
      if (sampleUrlRef.current) {
        URL.revokeObjectURL(sampleUrlRef.current);
      }
      builtInBgmRef.current?.stop();
      abortRef.current?.abort();
      exportAbortRef.current?.abort();
    };
  }, []);

  const stopPreviewBgm = () => {
    if (bgmAudioRef.current) {
      bgmAudioRef.current.pause();
    }
    builtInBgmRef.current?.stop();
    builtInBgmRef.current = null;
  };

  const handleSelectLang = (nextLang: TargetLanguage) => {
    setTargetLang(nextLang);
    const matching = VOICE_OPTIONS.find((v) => v.lang === nextLang);
    if (matching) {
      setVoiceId(matching.id);
    }
  };

  const handleTestVoice = async () => {
    setSampleError('');
    const langObj = LANGUAGE_OPTIONS.find((l) => l.id === targetLang) || LANGUAGE_OPTIONS[0];
    setIsTestingVoice(true);
    try {
      let res: Response;
      if (voiceId === 'dual-mm') {
        res = await fetch('/api/tts/multi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            segments: [
              { text: 'မင်္ဂလာပါခင်ဗျာ။ ကျွန်တော် သီဟပါ။', voice: 'my-MM-ThihaNeural' },
              { text: 'မင်္ဂလာပါရှင်။ ကျွန်မ နီလာပါ။ အတူတူ Recap ပြောပြပေးပါမယ်။', voice: 'my-MM-NilarNeural' },
            ],
            ratePercent: 0,
            pitchHz: 0,
          }),
        });
      } else {
        res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: langObj.sample,
            voice: voiceId,
            ratePercent: 0,
            pitchHz: 0,
          }),
        });
      }
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(err?.error || 'အသံနမူနာ ထုတ်၍မရပါ။');
      }
      const blob = await res.blob();
      if (sampleUrlRef.current) {
        URL.revokeObjectURL(sampleUrlRef.current);
      }
      const url = URL.createObjectURL(blob);
      sampleUrlRef.current = url;
      if (sampleAudioRef.current) {
        sampleAudioRef.current.src = url;
        await sampleAudioRef.current.play().catch(() => undefined);
      }
    } catch (err) {
      setSampleError(err instanceof Error ? err.message : 'အသံနမူနာ ဖွင့်၍မရပါ။');
    } finally {
      setIsTestingVoice(false);
    }
  };

  const handleLogoFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] || null;
    if (picked) {
      onWatermarkLogoSelect(picked);
      onWatermarkChange({ ...watermark, enabled: true });
    }
    e.target.value = '';
  };

  const handleBgmFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] || null;
    if (picked) {
      onBgmFileSelect(picked);
      onBgmChange({ ...bgm, enabled: true, useBuiltIn: false });
    }
    e.target.value = '';
  };

  const handleStartProcess = async () => {
    if (manualAi) {
      onOpenManualAi(part);
      return;
    }
    setRunError('');
    setPhase('processing');
    setProgress(8);
    setActiveStageIdx(0);
    setStatusMessage('ဗီဒီယိုဖိုင် ဖွင့်လို့ရမရ စစ်ဆေးနေပါသည်...');

    if (copyrightProtect) {
      onApplyCopyrightCanvas();
    }

    const controller = new AbortController();
    abortRef.current = controller;

    const voiceObj = VOICE_OPTIONS.find((v) => v.id === voiceId) || VOICE_OPTIONS[0];

    try {
      const result = await onRunRecapForWizard(
        {
          part,
          targetLang,
          voiceId,
          voiceLabel: voiceObj.label,
          copyrightProtect,
          stylePreset,
          glossary: characterNotes,
        },
        (pct, msg, stIdx) => {
          setProgress(pct);
          setStatusMessage(msg);
          setActiveStageIdx(stIdx);
        },
        controller.signal
      );

      setDoneRecap(result.recap);
      setDoneAudioUrl(result.audioUrl);
      setDoneAudioMime(result.audioMime);
      setActiveCueText(result.recap.srtCues[0]?.text || result.recap.paragraphs[0]?.slice(0, 60) || '');
      setProgress(100);
      setActiveStageIdx(CHECKLIST_STEPS.length);
      setPhase('done');
    } catch (err) {
      if (controller.signal.aborted) {
        setPhase('wizard');
        setStep(3);
        return;
      }
      setRunError(
        err instanceof Error ? err.message : 'Recap to Recap လုပ်ဆောင်မှု မအောင်မြင်ပါ။'
      );
      setPhase('wizard');
      setStep(3);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleStopProcess = () => {
    abortRef.current?.abort();
  };

  const handleToggleSyncedPlay = () => {
    const vid = previewVideoRef.current;
    const aud = dubAudioRef.current;
    if (!vid || !aud) return;
    if (isSyncedPlaying) {
      vid.pause();
      aud.pause();
      stopPreviewBgm();
      setIsSyncedPlaying(false);
      return;
    }
    vid.currentTime = part.startSec;
    aud.currentTime = 0;
    vid.muted = true;
    vid.play().catch(() => undefined);
    aud.play().catch(() => undefined);

    if (bgm.enabled) {
      const duckScale = bgm.autoDuck ? 0.32 : 1;
      if (bgmPreviewUrl && bgmAudioRef.current) {
        bgmAudioRef.current.volume = Math.max(0, Math.min(1, (bgm.volume / 100) * duckScale));
        bgmAudioRef.current.currentTime = 0;
        bgmAudioRef.current.play().catch(() => undefined);
      } else if (bgm.useBuiltIn) {
        stopPreviewBgm();
        const ctrl = createAmbientBgmController(bgm.volume);
        ctrl.setDucking(bgm.autoDuck);
        ctrl.start();
        builtInBgmRef.current = ctrl;
      }
    }

    setIsSyncedPlaying(true);
  };

  const handleExportVideo = async () => {
    if (!file || !doneRecap || isExporting) return;
    setExportError('');
    setIsExporting(true);
    setExportPercent(2);
    setExportMsg('Export ပြင်ဆင်နေပါသည်...');
    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      const { blob, ext } = await exportBurnedVideo({
        videoFile: file,
        startSec: part.startSec,
        endSec: part.endSec,
        dubAudioUrl: doneAudioUrl || undefined,
        cues: doneRecap.srtCues,
        subtitleStyle,
        watermark,
        watermarkLogoUrl,
        bgmFile: bgm.enabled && !bgm.useBuiltIn ? bgmFile : null,
        bgmEnabled: bgm.enabled,
        bgmUseBuiltIn: bgm.useBuiltIn,
        bgmVolume: bgm.volume,
        bgmAutoDuck: bgm.autoDuck,
        copyrightProtect,
        canvasSettings: canvas,
        speed,
        signal: controller.signal,
        onProgress: (pct, msg) => {
          setExportPercent(pct);
          setExportMsg(msg);
        },
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mini-recap-part-${part.index}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setExportMsg(`ဗီဒီယို (.${ext}) ဒေါင်းလုဒ်ဆွဲပြီးပါပြီ ✓`);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'ဗီဒီယို Export ထုတ်ရာတွင် အမှားဖြစ်သွားပါသည်။'
      );
    } finally {
      setIsExporting(false);
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null;
      }
    }
  };

  const handleDownloadDubAudio = () => {
    if (!doneAudioUrl) return;
    const ext = doneAudioMime.includes('wav') ? 'wav' : 'mp3';
    const a = document.createElement('a');
    a.href = doneAudioUrl;
    a.download = `mini-recap-part-${part.index}-dub.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleCopyScript = async () => {
    if (!doneRecap) return;
    const ok = await copyTextSafe(`${doneRecap.title}\n\n${doneRecap.paragraphs.join('\n\n')}`);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (Math.max(0, Math.min(100, progress)) / 100) * circumference;

  return (
    <div className="space-y-5">
      <audio ref={sampleAudioRef} className="hidden" />
      {bgmPreviewUrl ? (
        <audio ref={bgmAudioRef} src={bgmPreviewUrl} loop className="hidden" />
      ) : null}

      {/* Top wizard bar */}
      <div className="flex items-center justify-between gap-3 border-b border-line pb-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (phase === 'processing') handleStopProcess();
              stopPreviewBgm();
              exportAbortRef.current?.abort();
              onBack();
            }}
            aria-label="အပိုင်းများသို့ ပြန်သွားမယ်"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface text-ink hover:bg-surface-muted cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-ink sm:text-lg">
              Recap to Recap
            </h3>
            <p className="truncate text-[11px] font-medium text-gold-ink tabular-nums">
              အပိုင်း {part.index} / {totalParts} · {formatDisplayDuration(part.startSec)} – {formatDisplayDuration(part.endSec)}
            </p>
          </div>
        </div>
      </div>

      {/* Stepper */}
      {phase === 'wizard' ? (
        <div className="grid grid-cols-3 gap-2">
          {[
            { num: 1 as const, label: 'ဗီဒီယို' },
            { num: 2 as const, label: 'ဘာသာနှင့် ဟန်' },
            { num: 3 as const, label: 'အသံနှင့် ပုံစံ' },
          ].map((item) => {
            const isActive = step === item.num;
            const isDone = step > item.num;
            return (
              <button
                key={item.num}
                type="button"
                onClick={() => setStep(item.num)}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'border-gold bg-obsidian text-gold-bright'
                    : isDone
                      ? 'border-gold/50 bg-gold-tint text-gold-ink'
                      : 'border-line bg-canvas text-ink-secondary'
                }`}
              >
                {isDone ? (
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <span className="font-mono text-[11px]">{item.num}</span>
                )}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Step 1 */}
      {phase === 'wizard' && step === 1 ? (
        <div className="rounded-2xl border border-line bg-canvas/70 p-4 sm:p-5 space-y-4">
          <h4 className="text-lg font-bold text-ink">သင့်ဗီဒီယိုကို ထည့်ပါ</h4>

          <div>
            <p className="mb-1 text-xs font-medium text-ink-secondary">ဗီဒီယို ခေါင်းစဉ်</p>
            <div className="rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-sm font-medium text-ink truncate">
              {videoTitle || file?.name || 'ရွေးချယ်ထားသော ဗီဒီယို'}
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-gold/40 bg-gold-tint px-3.5 py-2.5 text-xs leading-relaxed text-ink">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
            <span>
              Video လုပ်နေစဉ် စက်ထဲက မူရင်း Video ဖိုင်ကို မဖျက်ပါနဲ့။ ဗီဒီယိုကို ဆာဗာပေါ် မတင်ဘဲ ဤအပိုင်း၏ အသံကိုသာ ခွဲထုတ်ပို့ဆောင်ပါမည်။
            </span>
          </div>

          <p className="font-mono text-xs font-semibold text-gold-ink tabular-nums">
            ဗီဒီယိုရှည်ရဲ့ အပိုင်း: {part.index} / {totalParts} · {formatDisplayDuration(part.startSec)} – {formatDisplayDuration(part.endSec)}
          </p>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="min-h-[48px] w-full rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
            >
              ဆက်သွားမယ်
            </button>
            <button
              type="button"
              onClick={onBack}
              className="min-h-[42px] w-full rounded-xl text-xs font-semibold text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              ‹ ပြန်သွားမယ်
            </button>
          </div>
        </div>
      ) : null}

      {/* Step 2: Language + Recap Style Preset + Character Glossary */}
      {phase === 'wizard' && step === 2 ? (
        <div className="rounded-2xl border border-line bg-canvas/70 p-4 sm:p-5 space-y-4">
          <h4 className="text-lg font-bold text-ink">ဘာသာစကား နှင့် အပြောဟန် ရွေးပါ</h4>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-ink-secondary">ထွက်လာမည့် ဘာသာစကား</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {LANGUAGE_OPTIONS.map((lang) => {
                const selected = targetLang === lang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => handleSelectLang(lang.id)}
                    className={`flex min-h-[46px] items-center justify-between rounded-xl border px-4 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'border-gold bg-obsidian text-gold-bright'
                        : 'border-line-strong bg-surface text-ink hover:border-gold'
                    }`}
                  >
                    <span>{lang.label}</span>
                    {selected ? <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Recap Style & Hook Presets */}
          <div>
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-ink-secondary">
              <Sparkles className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
              <span>Recap အပြောဟန် / Hook Preset</span>
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {RECAP_STYLE_OPTIONS.map((opt) => {
                const selected = stylePreset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onStylePresetChange(opt.id)}
                    className={`rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-gold bg-gold-tint text-ink'
                        : 'border-line-strong bg-surface text-ink hover:border-gold'
                    }`}
                  >
                    <p className="text-xs font-bold">{opt.label}</p>
                    <p className="mt-0.5 text-[11px] text-ink-muted">{opt.hint}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Character Name Glossary Auto-Apply */}
          <div>
            <label
              htmlFor="wizard-glossary-input"
              className="mb-1.5 block text-xs font-semibold text-ink-secondary"
            >
              ဇာတ်ကောင်အမည် မှတ်ချက် (Glossary · မဖြစ်မနေမဟုတ်)
            </label>
            <textarea
              id="wizard-glossary-input"
              rows={2}
              value={characterNotes}
              onChange={(e) => onCharacterNotesChange(e.target.value)}
              placeholder="ဥပမာ - Lin = လင်း, Master Chen = ဆရာချန် (AI က အပိုင်းတိုင်းမှာ အမည်တူညီအောင် သုံးပေးပါမယ်)"
              className="w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2 text-xs leading-relaxed text-ink focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/30"
            />
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="min-h-[48px] w-full rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
            >
              ဆက်သွားမယ်
            </button>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="min-h-[42px] w-full rounded-xl text-xs font-semibold text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              ‹ ပြန်သွားမယ်
            </button>
          </div>
        </div>
      ) : null}

      {/* Step 3: Voice + Multi-Speaker + BGM Auto-Duck + Watermark + Copyright */}
      {phase === 'wizard' && step === 3 ? (
        <div className="rounded-2xl border border-line bg-canvas/70 p-4 sm:p-5 space-y-4">
          <h4 className="text-lg font-bold text-ink">အသံနဲ့ ပုံစံ</h4>

          <div>
            <label htmlFor="wizard-voice-select" className="mb-1.5 block text-xs font-semibold text-ink-secondary">
              အသံ (Edge Neural TTS · တစ်ဦး သို့မဟုတ် တွဲဖက်)
            </label>
            <select
              id="wizard-voice-select"
              value={voiceId}
              onChange={(e) => setVoiceId(e.target.value)}
              className="min-h-[46px] w-full rounded-xl border border-line-strong bg-surface px-3.5 text-sm font-medium text-ink focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/30"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={isTestingVoice}
              onClick={handleTestVoice}
              className="mt-2.5 inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 text-xs font-semibold text-ink hover:bg-surface-muted disabled:opacity-50 cursor-pointer"
            >
              {isTestingVoice ? (
                <Loader2 className="h-3.5 w-3.5 animate-subtle-spin text-gold-ink" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
              )}
              <span>အသံနမူနာ နားထောင်မယ်</span>
            </button>

            {sampleError ? (
              <p role="alert" className="mt-1.5 text-xs text-rose-400">
                {sampleError}
              </p>
            ) : null}
          </div>

          {/* BGM + Auto Ducking Card */}
          <div className="rounded-xl border border-line bg-surface p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                  <Music className="h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
                  <span>နောက်ခံတေးဂီတ (BGM)</span>
                </div>
                <p className="mt-0.5 text-xs text-ink-muted">
                  စကားပြောသံလာချိန် Auto Ducking ဖြင့် တေးဂီတအသံကို အလိုအလျောက် တိုးပေးပါမည်။
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={bgm.enabled}
                aria-label="BGM ဖွင့်မယ်"
                onClick={() => onBgmChange({ ...bgm, enabled: !bgm.enabled })}
                className={`mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                  bgm.enabled ? 'bg-gold justify-end' : 'bg-line-strong justify-start'
                }`}
              >
                <span className="h-5 w-5 rounded-full bg-white shadow-xs" />
              </button>
            </div>

            {bgm.enabled ? (
              <div className="space-y-2.5 border-t border-line pt-2.5 text-xs">
                <input
                  ref={bgmInputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a"
                  onChange={handleBgmFileChange}
                  className="sr-only"
                />
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onBgmChange({ ...bgm, useBuiltIn: true })}
                    className={`min-h-[36px] rounded-lg border px-2 font-semibold cursor-pointer ${
                      bgm.useBuiltIn
                        ? 'border-gold bg-obsidian text-gold-bright'
                        : 'border-line-strong bg-canvas text-ink'
                    }`}
                  >
                    Built-in Soft BGM
                  </button>
                  <button
                    type="button"
                    onClick={() => bgmInputRef.current?.click()}
                    className={`min-h-[36px] truncate rounded-lg border px-2 font-semibold cursor-pointer ${
                      !bgm.useBuiltIn && bgmFile
                        ? 'border-gold bg-gold-tint text-gold-ink'
                        : 'border-line-strong bg-canvas text-ink'
                    }`}
                  >
                    {bgmFile ? bgmFile.name : 'MP3/WAV တင်မယ်'}
                  </button>
                </div>

                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="text-ink-secondary">BGM အသံအတိုးအကျယ်</span>
                    <span className="font-mono font-semibold text-gold-ink tabular-nums">
                      {bgm.volume}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={80}
                    step={5}
                    value={bgm.volume}
                    onChange={(e) => onBgmChange({ ...bgm, volume: Number(e.target.value) })}
                    className="w-full accent-[#d9a441]"
                  />
                </div>

                <label className="flex items-center justify-between cursor-pointer">
                  <span className="font-medium text-ink">Auto Ducking (အသံပြောချိန် လျှော့ပေး)</span>
                  <input
                    type="checkbox"
                    checked={bgm.autoDuck}
                    onChange={(e) => onBgmChange({ ...bgm, autoDuck: e.target.checked })}
                    className="h-4 w-4 accent-[#d9a441]"
                  />
                </label>
              </div>
            ) : null}
          </div>

          {/* Channel Watermark / Logo Overlay Card */}
          <div className="rounded-xl border border-line bg-surface p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                  <ImageIcon className="h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
                  <span>Channel Logo / Watermark</span>
                </div>
                <p className="mt-0.5 text-xs text-ink-muted">
                  စာသား သို့မဟုတ် Logo ပုံကို ဗီဒီယိုထောင့်တွင် တင်ထားပြီး Export ထုတ်ရာတွင် တစ်ပါတည်း ပါဝင်စေပါမည်။
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={watermark.enabled}
                aria-label="Watermark ဖွင့်မယ်"
                onClick={() => onWatermarkChange({ ...watermark, enabled: !watermark.enabled })}
                className={`mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                  watermark.enabled ? 'bg-gold justify-end' : 'bg-line-strong justify-start'
                }`}
              >
                <span className="h-5 w-5 rounded-full bg-white shadow-xs" />
              </button>
            </div>

            {watermark.enabled ? (
              <div className="space-y-2.5 border-t border-line pt-2.5 text-xs">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleLogoFileChange}
                  className="sr-only"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={watermark.text}
                    onChange={(e) => onWatermarkChange({ ...watermark, text: e.target.value })}
                    placeholder="Channel နာမည်"
                    className="min-h-[38px] flex-1 rounded-lg border border-line-strong bg-canvas px-3 text-xs text-ink focus:border-gold focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-lg border border-line-strong bg-canvas px-3 font-semibold text-ink hover:bg-surface-muted cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                    <span>{watermarkLogoUrl ? 'Logo ပြောင်း' : 'Logo တင်'}</span>
                  </button>
                  {watermarkLogoUrl ? (
                    <button
                      type="button"
                      onClick={() => onWatermarkLogoSelect(null)}
                      aria-label="Logo ဖယ်မယ်"
                      className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-line-strong text-ink-muted hover:text-rose-400 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {WATERMARK_POSITIONS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onWatermarkChange({ ...watermark, position: p.id })}
                      className={`min-h-[32px] rounded-lg border px-1 text-[11px] font-medium cursor-pointer ${
                        watermark.position === p.id
                          ? 'border-gold bg-obsidian text-gold-bright'
                          : 'border-line-strong bg-canvas text-ink'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="text-ink-secondary">ထင်ရှားမှု (Opacity)</span>
                    <span className="font-mono font-semibold text-gold-ink tabular-nums">
                      {watermark.opacity}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={100}
                    step={5}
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

          {/* Copyright Protection Toggle */}
          <div className="flex items-start justify-between gap-3 rounded-xl border border-line bg-surface p-3.5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <ShieldCheck className="h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
                <span>Copyright ကာကွယ်မှု</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                Zoom · Mirror · Color အနည်းငယ် အလိုအလျောက် ထည့်ပေးပါမယ်။ အသံနဲ့ ရုပ် မကွဲပါ။
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={copyrightProtect}
              aria-label="Copyright ကာကွယ်မှု"
              onClick={() => setCopyrightProtect((v) => !v)}
              className={`mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                copyrightProtect ? 'bg-gold justify-end' : 'bg-line-strong justify-start'
              }`}
            >
              <span className="h-5 w-5 rounded-full bg-white shadow-xs" />
            </button>
          </div>

          {/* Manual AI Toggle */}
          <div className="flex items-start justify-between gap-3 rounded-xl border border-line bg-surface p-3.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-ink">Manual AI</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                ChatGPT / Gemini App မှာ Script ကို ကိုယ်တိုင်တောင်းမယ်။ လိုမှသာ ဖွင့်ပါ။
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={manualAi}
              aria-label="Manual AI"
              onClick={() => setManualAi((v) => !v)}
              className={`mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors cursor-pointer ${
                manualAi ? 'bg-obsidian justify-end' : 'bg-line-strong justify-start'
              }`}
            >
              <span className="h-5 w-5 rounded-full bg-white shadow-xs" />
            </button>
          </div>

          {runError ? (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span>{runError}</span>
            </div>
          ) : null}

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={handleStartProcess}
              className="min-h-[48px] w-full rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
            >
              {manualAi ? 'Manual AI သို့ ဆက်သွားမယ်' : 'လုပ်ဆောင်မယ်'}
            </button>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="min-h-[42px] w-full rounded-xl text-xs font-semibold text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              ‹ ပြန်သွားမယ်
            </button>
          </div>
        </div>
      ) : null}

      {/* Processing Ring */}
      {phase === 'processing' ? (
        <div className="rounded-2xl border border-gold/40 bg-obsidian p-6 text-center text-stone-100 space-y-5">
          <p className="truncate text-sm font-semibold text-gold-bright">
            {videoTitle || part.label}
          </p>

          <div className="relative mx-auto flex h-36 w-36 items-center justify-center">
            <svg className="h-full w-full -rotate-90" viewBox="0 0 132 132" aria-hidden="true">
              <circle
                cx="66"
                cy="66"
                r={radius}
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="9"
              />
              <circle
                cx="66"
                cy="66"
                r={radius}
                fill="none"
                stroke="#e5b75a"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-all duration-300"
              />
            </svg>
            <span className="absolute font-display text-3xl font-bold text-white tabular-nums">
              {Math.round(progress)}%
            </span>
          </div>

          <div className="rounded-xl bg-white/5 p-4 text-left space-y-2">
            <p className="text-sm font-bold text-white">{statusMessage || 'လုပ်ဆောင်နေပါသည်...'}</p>
            <ul className="space-y-1.5 text-xs">
              {CHECKLIST_STEPS.map((label, idx) => {
                const isDone = idx < activeStageIdx;
                const isCurrent = idx === activeStageIdx;
                return (
                  <li
                    key={label}
                    className={`flex items-center gap-2 ${
                      isDone
                        ? 'text-emerald-400'
                        : isCurrent
                          ? 'text-gold-bright font-semibold'
                          : 'text-stone-400'
                    }`}
                  >
                    {isDone ? (
                      <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : isCurrent ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-subtle-spin" aria-hidden="true" />
                    ) : (
                      <span className="inline-block h-2 w-2 rounded-full bg-stone-600 ml-0.5 mr-1" />
                    )}
                    <span>{label}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          <button
            type="button"
            onClick={handleStopProcess}
            className="min-h-[44px] w-full rounded-xl border border-white/20 bg-white/5 text-sm font-semibold text-white hover:bg-white/10 cursor-pointer"
          >
            အလုပ် ရပ်မယ်
          </button>
        </div>
      ) : null}

      {/* Ready / Done View */}
      {phase === 'done' && doneRecap ? (
        <div className="rounded-2xl border border-gold/50 bg-obsidian p-5 text-stone-100 space-y-4">
          <div className="flex items-center gap-2.5 text-gold-bright">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold/20">
              <Upload className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h4 className="text-lg font-bold text-white">သင့်ဗီဒီယို</h4>
              <p className="text-xs text-stone-300">
                Recap ဇာတ်ညွှန်း + Edge TTS အသံ + စာတန်းထိုး အဆင်သင့်ဖြစ်ပါပြီ ✓
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-white/5 p-3.5">
            <p className="text-sm font-semibold text-white">{doneRecap.title}</p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div className="h-full w-full bg-gold" />
            </div>
            <p className="mt-2 text-xs text-stone-300">
              မူရင်းဖိုင်ကို စက်ထဲတွင် ထိန်းသိမ်းထားပါသည်။
              {copyrightProtect ? ' · Copyright ကာကွယ်မှု' : ''}
              {bgm.enabled ? ' · BGM Auto-Duck' : ''}
              {watermark.enabled ? ' · Watermark' : ''}
            </p>
          </div>

          {/* Synchronized Video + Burmese Dub Audio + Subtitle + Watermark Overlay */}
          {videoPreviewUrl ? (
            <div className="relative overflow-hidden rounded-xl border border-white/15 bg-black aspect-video">
              <video
                ref={previewVideoRef}
                src={videoPreviewUrl}
                muted
                playsInline
                preload="metadata"
                style={{
                  transform: copyrightProtect ? 'scale(1.06) scaleX(-1)' : undefined,
                  filter: copyrightProtect ? 'contrast(1.05) saturate(1.08)' : undefined,
                }}
                className="h-full w-full object-contain"
              />

              {/* Live Watermark Overlay */}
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

              {activeCueText ? (
                <div className="pointer-events-none absolute inset-x-3 bottom-4 z-10 flex justify-center text-center">
                  <span
                    className={`myanmar-prose inline-block max-w-[92%] rounded-md px-2.5 py-0.5 ${subtitleBgClass(subtitleStyle.bgMode)}`}
                    style={{
                      color: subtitleStyle.textColor,
                      fontSize: `${Math.max(13, Math.min(22, Math.round(subtitleStyle.fontSize * 0.85)))}px`,
                      fontWeight: subtitleStyle.bold ? 700 : 400,
                      textShadow: subtitleTextShadow(subtitleStyle),
                      lineHeight: 1.45,
                    }}
                  >
                    {activeCueText}
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}

          {doneAudioUrl ? (
            <audio
              ref={dubAudioRef}
              src={doneAudioUrl}
              controls
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                const match = doneRecap.srtCues.find((c) => t >= c.startSec && t <= c.endSec);
                if (match) setActiveCueText(match.text);
              }}
              onEnded={() => {
                previewVideoRef.current?.pause();
                stopPreviewBgm();
                setIsSyncedPlaying(false);
              }}
              className="w-full"
            />
          ) : null}

          {videoPreviewUrl && doneAudioUrl ? (
            <button
              type="button"
              onClick={handleToggleSyncedPlay}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
            >
              {isSyncedPlaying ? (
                <>
                  <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Video + အသံ ရပ်မယ်</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Video ကြည့်မယ် (အသံ + စာတန်းထိုး)</span>
                </>
              )}
            </button>
          ) : null}

          {/* Real Burned-in Video Export Button */}
          {file && !file.type.startsWith('audio/') ? (
            <div className="rounded-xl border border-gold/40 bg-white/5 p-3 space-y-2.5">
              <button
                type="button"
                disabled={isExporting}
                onClick={handleExportVideo}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-bold text-obsidian hover:bg-emerald-400 disabled:opacity-60 cursor-pointer"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-subtle-spin" aria-hidden="true" />
                    <span className="tabular-nums">ဗီဒီယို ထုတ်နေပါသည်... {exportPercent}%</span>
                  </>
                ) : (
                  <>
                    <Film className="h-4 w-4" aria-hidden="true" />
                    <span>ဗီဒီယို ထုတ်မယ် (.mp4/.webm · စာတန်း + Watermark ပါ)</span>
                  </>
                )}
              </button>
              {isExporting ? (
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-200"
                      style={{ width: `${exportPercent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-stone-300">
                    <span>{exportMsg}</span>
                    <button
                      type="button"
                      onClick={() => exportAbortRef.current?.abort()}
                      className="text-red-300 hover:underline cursor-pointer"
                    >
                      ပယ်ဖျက်မယ်
                    </button>
                  </div>
                </div>
              ) : exportMsg ? (
                <p className="text-xs font-medium text-emerald-300">{exportMsg}</p>
              ) : null}
              {exportError ? (
                <p role="alert" className="text-xs text-red-300">
                  {exportError}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            {doneAudioUrl ? (
              <button
                type="button"
                onClick={handleDownloadDubAudio}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-gold/50 bg-gold/15 px-3 text-xs font-bold text-gold-bright hover:bg-gold/25 cursor-pointer"
              >
                <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                <span>အသံဖိုင် သိမ်း</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => triggerSrtDownload(doneRecap.srtContent, doneRecap.title)}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/5 px-3 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
            >
              <Subtitles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>.srt သိမ်း</span>
            </button>

            <button
              type="button"
              onClick={() => triggerAssDownload(doneRecap.srtCues, doneRecap.title, subtitleStyle)}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/5 px-3 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-gold-bright" aria-hidden="true" />
              <span>.ass (အရောင်ပါ)</span>
            </button>

            <button
              type="button"
              onClick={handleCopyScript}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/5 px-3 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'ကူးပြီးပါပြီ' : 'Script ကူးမယ်'}</span>
            </button>
          </div>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => onViewInResult(doneRecap)}
              className="min-h-[44px] w-full rounded-xl bg-surface text-sm font-bold text-ink hover:bg-canvas cursor-pointer"
            >
              ရလဒ်စာမျက်နှာမှာ ကြည့်မယ်
            </button>
            <button
              type="button"
              onClick={() => {
                stopPreviewBgm();
                onBack();
              }}
              className="min-h-[42px] w-full rounded-xl border border-white/15 bg-transparent text-xs font-semibold text-stone-300 hover:bg-white/10 cursor-pointer"
            >
              အပိုင်းများသို့ ပြန်သွားမယ်
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
