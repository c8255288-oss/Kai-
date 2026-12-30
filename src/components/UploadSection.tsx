import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import {
  AlertCircle,
  Film,
  Info,
  Link2,
  Loader2,
  ShieldCheck,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { formatFileSize, MAX_TOTAL_DURATION_SEC, MAX_VIDEO_DURATION_SEC } from '../lib/audio';
import { detectLinkPlatformLabel } from '../lib/linkDownloader';
import { formatDisplayDuration } from '../lib/srt';
import type { ServerCapabilities, TranscriptionEngine } from '../types/recap';

export type InputMode = 'file' | 'url' | 'manual';

interface UploadSectionProps {
  mode: InputMode;
  onModeChange: (mode: InputMode) => void;
  engine: TranscriptionEngine;
  onEngineChange: (engine: TranscriptionEngine) => void;
  capabilities: ServerCapabilities;
  selectedFile: File | null;
  fileDurationSec: number;
  isCheckingDuration: boolean;
  videoUrl: string;
  onVideoUrlChange: (url: string) => void;
  manualText: string;
  onManualTextChange: (text: string) => void;
  manualDurationSec: string;
  onManualDurationChange: (val: string) => void;
  onFileSelect: (file: File) => void;
  onClearFile: () => void;
  errorMessage: string;
  isProcessing: boolean;
  canSubmit: boolean;
  manualAiEnabled: boolean;
  onManualAiToggle: (enabled: boolean) => void;
  onOpenSplitTool: () => void;
  onOpenApiGuide?: () => void;
  onSubmit: () => void;
}

export function UploadSection({
  mode,
  onModeChange,
  engine,
  onEngineChange,
  capabilities,
  selectedFile,
  fileDurationSec,
  isCheckingDuration,
  videoUrl,
  onVideoUrlChange,
  manualText,
  onManualTextChange,
  manualDurationSec,
  onManualDurationChange,
  onFileSelect,
  onClearFile,
  errorMessage,
  isProcessing,
  canSubmit,
  manualAiEnabled,
  onManualAiToggle,
  onOpenSplitTool,
  onOpenApiGuide,
  onSubmit,
}: UploadSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [selectedFile]);

  const isLongVideo = fileDurationSec > MAX_VIDEO_DURATION_SEC + 0.5;
  const isOverMaxTotal = fileDurationSec > MAX_TOTAL_DURATION_SEC + 1;
  const isAudioFile = selectedFile ? selectedFile.type.startsWith('audio/') : false;
  const assemblyMissingKey =
    mode !== 'manual' && engine === 'assemblyai' && !capabilities.assemblyAiReady;

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onFileSelect(file);
    }
    event.target.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (isProcessing) return;
    const file = event.dataTransfer.files?.[0];
    if (file) {
      onFileSelect(file);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isProcessing) {
      setIsDragging(true);
    }
  };

  return (
    <section
      id="upload"
      aria-labelledby="upload-heading"
      className="scroll-mt-20 studio-panel rounded-2xl p-5 sm:p-6"
    >
      <div className="mb-4">
        <h2
          id="upload-heading"
          className="text-base font-bold text-ink sm:text-lg"
        >
          ၁။ ဗီဒီယို သို့မဟုတ် စာသား ထည့်သွင်းရန်
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
          ဖိုင်တင်ပါ၊ လင့်ခ်ထည့်ပါ သို့မဟုတ် Manual စာသားဖြင့် ၂၄ နာရီ အချိန်မရွေး Recap ထုတ်နိုင်ပါသည်။
        </p>
      </div>

      {/* Mode switcher */}
      <div
        role="tablist"
        aria-label="ဗီဒီယို ထည့်သွင်းနည်း ရွေးချယ်ရန်"
        className="mb-5 grid grid-cols-3 gap-1 rounded-xl bg-surface-muted p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'file'}
          disabled={isProcessing}
          onClick={() => onModeChange('file')}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 sm:text-sm ${
            mode === 'file'
              ? 'bg-surface text-ink shadow-xs'
              : 'text-ink-secondary hover:text-ink'
          }`}
        >
          <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>ဖိုင်တင်</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'url'}
          disabled={isProcessing}
          onClick={() => onModeChange('url')}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 sm:text-sm ${
            mode === 'url'
              ? 'bg-surface text-ink shadow-xs'
              : 'text-ink-secondary hover:text-ink'
          }`}
        >
          <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>လင့်ခ်</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'manual'}
          disabled={isProcessing}
          onClick={() => onModeChange('manual')}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 sm:text-sm ${
            mode === 'manual'
              ? 'bg-surface text-ink shadow-xs'
              : 'text-ink-secondary hover:text-ink'
          }`}
        >
          <Type className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>စာသား</span>
        </button>
      </div>

      {mode === 'file' ? (
        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,audio/*"
            onChange={handleFileChange}
            className="sr-only"
            aria-label="ဗီဒီယိုဖိုင် ရွေးချယ်ရန်"
            disabled={isProcessing}
          />

          {!selectedFile ? (
            <div
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={() => setIsDragging(false)}
              className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
                isDragging
                  ? 'border-gold bg-gold-tint'
                  : 'border-line-strong bg-canvas/70 hover:border-gold/80'
              }`}
            >
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-gold/30 bg-gold/12 text-gold-bright">
                <Film className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-ink">
                ဖုန်း သို့မဟုတ် ကွန်ပျူတာမှ ဗီဒီယိုရွေးပါ
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                MP4, MOV, WebM, MP3 · ၄ နာရီအထိ (04:00:00)
              </p>
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface-muted px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:border-gold/60 hover:bg-surface whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>ဖိုင်ရွေးချယ်မယ်</span>
              </button>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-line bg-canvas/60">
              {previewUrl && !isAudioFile ? (
                <div className="bg-obsidian">
                  <video
                    src={previewUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="max-h-56 w-full object-contain"
                  />
                </div>
              ) : previewUrl && isAudioFile ? (
                <div className="border-b border-line bg-surface-muted/70 px-4 py-3">
                  <audio src={previewUrl} controls className="w-full" />
                </div>
              ) : null}

              <div className="flex items-start justify-between gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">
                    {selectedFile.name}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-secondary tabular-nums">
                    {isCheckingDuration ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Loader2 className="h-3.5 w-3.5 animate-subtle-spin" aria-hidden="true" />
                        <span>အချိန် စစ်ဆေးနေသည်...</span>
                      </span>
                    ) : fileDurationSec > 0 ? (
                      <span
                        className={
                          isOverMaxTotal
                            ? 'font-semibold text-rose-400'
                            : 'font-semibold text-gold-ink'
                        }
                      >
                        {formatDisplayDuration(fileDurationSec)}
                        {isOverMaxTotal
                          ? ' (၄ နာရီထက် ရှည်နေပါသည်)'
                          : isLongVideo
                            ? ' (အလိုအလျောက် အပိုင်းခွဲ ဘာသာပြန်မည်)'
                            : ''}
                      </span>
                    ) : (
                      <span>အချိန် မဖတ်နိုင်ပါ</span>
                    )}
                    <span aria-hidden="true" className="text-line-strong">
                      ·
                    </span>
                    <span>{formatFileSize(selectedFile.size)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={onClearFile}
                  aria-label="ဖိုင်ဖယ်ရှားမယ်"
                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink disabled:opacity-40 cursor-pointer shrink-0"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : mode === 'url' ? (
        <div className="space-y-3">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="video-url-input"
                className="block text-sm font-medium text-ink"
              >
                တိုက်ရိုက် ဗီဒီယို / RedNote / Social လင့်ခ်
              </label>
              {detectLinkPlatformLabel(videoUrl) ? (
                <span className="rounded-md bg-gold-soft px-2 py-0.5 text-[11px] font-bold text-gold-bright">
                  {detectLinkPlatformLabel(videoUrl)}
                </span>
              ) : null}
            </div>
            <input
              id="video-url-input"
              type="text"
              inputMode="url"
              placeholder="RedNote / Facebook / TikTok / YouTube / MP4 လင့်ခ် (Share Text အပါအဝင်)"
              value={videoUrl}
              disabled={isProcessing}
              onChange={(e) => onVideoUrlChange(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-line-strong bg-canvas/50 px-4 py-3 text-sm text-ink placeholder:text-ink-muted focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30 disabled:opacity-60"
            />
          </div>
          <p className="text-xs leading-relaxed text-ink-muted">
            RedNote (Xiaohongshu share text အပါအဝင်) · Facebook (/share/v/) · TikTok · YouTube · Instagram · Bilibili · Douyin · X/Twitter · Vimeo · .mp4/.mov/.webm လင့်ခ်များကို တိုက်ရိုက် ဆွဲယူနိုင်ပါသည်။
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          <div>
            <label
              htmlFor="manual-text-input"
              className="mb-1.5 block text-sm font-medium text-ink"
            >
              မူရင်း စာသား / Transcript (Manual AI)
            </label>
            <textarea
              id="manual-text-input"
              rows={6}
              value={manualText}
              disabled={isProcessing}
              onChange={(e) => onManualTextChange(e.target.value)}
              placeholder="အင်္ဂလိပ်/အခြားဘာသာ စာတန်းထိုး သို့မဟုတ် ပြောဆိုထားသည့် စာသားများကို ဤနေရာတွင် ကူးထည့်ပါ..."
              className="w-full rounded-xl border border-line-strong bg-canvas/50 px-4 py-3 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30 disabled:opacity-60"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="manual-duration-input"
              className="text-xs font-medium text-ink-secondary"
            >
              ခန့်မှန်း ဗီဒီယိုအရှည် (စက္ကန့် — မဖြစ်မနေမဟုတ်)
            </label>
            <input
              id="manual-duration-input"
              type="number"
              min={5}
              max={14400}
              inputMode="numeric"
              placeholder="ဥပမာ 90"
              value={manualDurationSec}
              disabled={isProcessing}
              onChange={(e) => onManualDurationChange(e.target.value)}
              className="min-h-[40px] w-28 rounded-lg border border-line-strong bg-canvas/50 px-3 py-1.5 text-sm font-mono tabular-nums text-ink placeholder:text-ink-muted focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30 disabled:opacity-60"
            />
          </div>
        </div>
      )}

      {/* Manual AI transcription engine selector for file & URL modes */}
      {mode !== 'manual' ? (
        <div className="mt-5 border-t border-line/80 pt-4">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-ink-secondary">
              အသံမှ စာသားပြောင်း AI ရွေးချယ်ရန် (Manual)
            </span>
            <span className="text-[11px] text-ink-muted">
              {capabilities.assemblyAiReady ? 'အင်ဂျင် ၂ ခု အဆင်သင့်' : 'Gemini အဆင်သင့်'}
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label="အသံစာသားပြောင်း AI အင်ဂျင်"
            className="grid grid-cols-2 gap-1 rounded-xl bg-surface-muted p-1"
          >
            <button
              type="button"
              role="radio"
              aria-checked={engine === 'gemini'}
              disabled={isProcessing}
              onClick={() => onEngineChange('gemini')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 sm:text-sm ${
                engine === 'gemini'
                  ? 'bg-obsidian text-gold-bright shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              Gemini AI
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={engine === 'assemblyai'}
              disabled={isProcessing}
              onClick={() => onEngineChange('assemblyai')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 sm:text-sm ${
                engine === 'assemblyai'
                  ? 'bg-obsidian text-gold-bright shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              AssemblyAI
            </button>
          </div>

          {assemblyMissingKey ? (
            <div className="mt-3 rounded-xl border border-gold/40 bg-gold-tint px-3.5 py-3 text-xs leading-relaxed text-ink">
              <div className="flex items-start gap-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
                <div className="space-y-2">
                  <p>
                    AssemblyAI အသုံးပြုရန် <span className="font-mono font-medium">Settings &gt; Secrets</span> တွင် <span className="font-mono font-medium">ASSEMBLYAI_API_KEY</span> ကို ထည့်သွင်းပေးပါ။
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    {onOpenApiGuide ? (
                      <button
                        type="button"
                        onClick={onOpenApiGuide}
                        className="font-semibold text-gold-bright underline underline-offset-2 hover:text-white cursor-pointer"
                      >
                        Secrets ထည့်နည်း ကြည့်မယ်
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onEngineChange('gemini')}
                      className="font-semibold text-ink-secondary underline underline-offset-2 hover:text-white cursor-pointer"
                    >
                      Gemini AI ပြောင်းသုံးမယ်
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Manual AI switch card (IMG 2 & IMG 8) */}
      {mode !== 'manual' ? (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-line bg-canvas/70 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-ink">Manual AI</p>
            <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
              ChatGPT / Gemini App မှာ Script ကို ကိုယ်တိုင်တောင်းမယ်။ လိုမှသာ ဖွင့်ပါ။
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={manualAiEnabled}
            onClick={() => onManualAiToggle(!manualAiEnabled)}
            className={`inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors cursor-pointer ${
              manualAiEnabled ? 'bg-obsidian justify-end' : 'bg-line-strong justify-start'
            }`}
          >
            <span
              className={`h-6 w-6 rounded-full shadow-xs transition-colors ${
                manualAiEnabled ? 'bg-gold-bright' : 'bg-white'
              }`}
            />
          </button>
        </div>
      ) : null}

      {mode === 'file' && selectedFile && isOverMaxTotal ? (
        <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs leading-relaxed text-rose-200">
          <p>
            ဤဗီဒီယိုသည် ၄ နာရီထက် ရှည်နေပါသည်။ ၄ နာရီအောက် ဗီဒီယိုကို ရွေးချယ်ပေးပါ။
          </p>
        </div>
      ) : mode === 'file' && selectedFile && isLongVideo ? (
        <div className="mt-4 rounded-xl border border-gold/40 bg-gold-tint px-4 py-3 text-xs leading-relaxed text-ink">
          <p>
            ဤဗီဒီယိုသည် ၃ မိနစ်ထက် ရှည်သော်လည်း တိုက်ရိုက် <strong>Recap လုပ်မယ်</strong> နှိပ်နိုင်ပါသည်။ စက်ထဲတွင် ၃ မိနစ်စီ အလိုအလျောက် ခွဲပြီး ၄ နာရီအထိ အဆက်မပြတ် ဘာသာပြန်ပေးပါမည်။
          </p>
          <button
            type="button"
            onClick={onOpenSplitTool}
            className="mt-2 font-bold text-gold-bright underline underline-offset-2 hover:text-white cursor-pointer"
          >
            ကိုယ်တိုင် အပိုင်းရွေးချင်ပါက အပိုင်းခွဲ Tool သို့ သွားမယ်
          </button>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm leading-relaxed text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <button
        type="button"
        disabled={
          isProcessing ||
          isCheckingDuration ||
          isOverMaxTotal ||
          (!manualAiEnabled && assemblyMissingKey) ||
          !canSubmit
        }
        onClick={
          manualAiEnabled && mode !== 'manual'
            ? () => onManualAiToggle(true)
            : onSubmit
        }
        className="mt-5 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-gold px-6 py-3 text-base font-bold text-obsidian shadow-[0_8px_24px_-10px_rgba(230,179,72,0.55)] transition-all duration-150 hover:bg-gold-bright active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-muted disabled:shadow-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        {isProcessing ? (
          <>
            <Loader2 className="h-4 w-4 animate-subtle-spin" aria-hidden="true" />
            <span>လုပ်ဆောင်နေပါသည်...</span>
          </>
        ) : manualAiEnabled && mode !== 'manual' ? (
          <span>Manual AI ဖြင့် ဆက်လုပ်မယ်</span>
        ) : (
          <span>Recap လုပ်မယ်</span>
        )}
      </button>

      <div className="mt-3.5 flex items-start gap-2 text-xs leading-relaxed text-ink-muted">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-ink" aria-hidden="true" />
        <span>
          ၂၄ နာရီ အကန့်အသတ်မရှိ ထုတ်ယူနိုင်ပြီး ဗီဒီယိုဖိုင်များကို ဆာဗာပေါ်တွင် မသိမ်းဆည်းပါ။
        </span>
      </div>
    </section>
  );
}
