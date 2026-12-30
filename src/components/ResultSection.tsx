import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Mic,
  Palette,
  RotateCcw,
  Subtitles,
} from 'lucide-react';
import { SubtitleStylePanel } from './SubtitleStylePanel';
import type { RecapResult, SubtitleStyleConfig } from '../types/recap';
import {
  buildSrtContent,
  formatDisplayDuration,
  formatSrtTime,
  scaleCuesBySpeed,
  subtitleBgClass,
  subtitleTextShadow,
  triggerAssDownload,
  triggerSrtDownload,
} from '../lib/srt';

interface ResultSectionProps {
  result: RecapResult | null;
  speed?: number;
  subtitleStyle: SubtitleStyleConfig;
  onSubtitleStyleChange: (next: SubtitleStyleConfig) => void;
  onSendToVoice?: (text: string) => void;
  onReset: () => void;
}

type ResultTab = 'script' | 'srt' | 'transcript';

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
}

export function ResultSection({
  result,
  speed = 1,
  subtitleStyle,
  onSubtitleStyleChange,
  onSendToVoice,
  onReset,
}: ResultSectionProps) {
  const [activeTab, setActiveTab] = useState<ResultTab>('script');
  const [copied, setCopied] = useState(false);
  const [showStylePanel, setShowStylePanel] = useState(false);

  useEffect(() => {
    setActiveTab('script');
    setCopied(false);
  }, [result]);

  const scaledCues = result ? scaleCuesBySpeed(result.srtCues, speed) : [];
  const scaledSrtContent = result ? buildSrtContent(scaledCues) : '';

  const handleCopy = async () => {
    if (!result) return;
    const textToCopy =
      activeTab === 'srt'
        ? scaledSrtContent
        : activeTab === 'transcript'
          ? result.transcript
          : `${result.title}\n\n${result.paragraphs.join('\n\n')}`;

    const ok = await copyTextSafe(textToCopy);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  const handleDownloadSrt = () => {
    if (!result) return;
    triggerSrtDownload(scaledSrtContent, result.title);
  };

  const handleDownloadAss = () => {
    if (!result) return;
    triggerAssDownload(scaledCues, result.title, subtitleStyle);
  };

  if (!result) {
    return (
      <section
        id="result"
        aria-labelledby="result-heading"
        className="scroll-mt-20 flex flex-col studio-panel rounded-2xl p-5 sm:p-6 lg:min-h-[540px]"
      >
        <h2
          id="result-heading"
          className="text-base font-bold text-ink sm:text-lg"
        >
          ၃။ Recap ရလဒ်
        </h2>

        <div className="flex flex-1 flex-col items-center justify-center py-14 text-center sm:py-20">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-gold/25 bg-gold/10 text-gold-bright">
            <FileText className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="max-w-sm text-sm font-semibold text-ink">
            မြန်မာ Recap ဇာတ်ညွှန်းနှင့် SRT စာတန်းထိုး ဤနေရာတွင် ပေါ်လာပါမည်
          </p>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-muted">
            ဗီဒီယိုဖိုင် တင်ပြီးနောက် ၅ မှ ၈ ပိုဒ်ပါ စကားပြောဟန် Recap ကို ဖတ်ရှု ကူးယူနိုင်ပြီး .srt ဖိုင်အဖြစ် ဒေါင်းလုဒ်ဆွဲနိုင်ပါသည်။
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <Copy className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
              <span>တစ်ချက်နှိပ် ကူးယူ</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Subtitles className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
              <span>UTF-8 .srt ဖိုင်</span>
            </span>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      id="result"
      aria-labelledby="result-heading"
      className="scroll-mt-20 studio-panel rounded-2xl p-5 sm:p-7"
    >
      <div className="flex flex-col gap-4 border-b border-line pb-5">
        <div>
          <p className="text-xs font-medium text-gold-ink">၃။ Recap ရလဒ်</p>
          <h2
            id="result-heading"
            className="mt-1.5 text-xl font-bold leading-snug text-ink sm:text-2xl text-balance"
          >
            {result.title}
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-secondary tabular-nums">
            <span>{result.paragraphs.length} ပိုဒ်</span>
            <span aria-hidden="true" className="text-line-strong">
              ·
            </span>
            <span>{result.srtCues.length} စာတန်း</span>
            {result.durationSec > 0 ? (
              <>
                <span aria-hidden="true" className="text-line-strong">
                  ·
                </span>
                <span>{formatDisplayDuration(result.durationSec)}</span>
              </>
            ) : null}
            {result.detectedLanguage ? (
              <>
                <span aria-hidden="true" className="text-line-strong">
                  ·
                </span>
                <span>မူရင်း: {result.detectedLanguage}</span>
              </>
            ) : null}
            {result.engineUsed ? (
              <>
                <span aria-hidden="true" className="text-line-strong">
                  ·
                </span>
                <span>
                  {result.engineUsed === 'assemblyai'
                    ? 'AssemblyAI'
                    : result.engineUsed === 'manual'
                      ? 'Manual AI'
                      : 'Gemini AI'}
                </span>
              </>
            ) : null}
          </div>
        </div>

        {/* Action buttons: large thumb-friendly targets */}
        <div className="grid grid-cols-1 gap-2.5 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={handleCopy}
            className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              copied
                ? 'bg-obsidian text-gold-bright'
                : 'bg-gold text-obsidian hover:bg-gold-bright'
            }`}
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>ကူးယူပြီးပါပြီ</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>ကူးယူမယ်</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadSrt}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface-muted px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-gold/60 hover:bg-surface whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-4 w-4 text-gold-bright" aria-hidden="true" />
            <span>.srt ဒေါင်းလုဒ်</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadAss}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-gold/45 bg-gold-tint px-4 py-2.5 text-sm font-semibold text-gold-bright transition-colors hover:bg-gold/20 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span
              className="h-3 w-3 rounded-sm border border-white/25"
              style={{ backgroundColor: subtitleStyle.textColor }}
              aria-hidden="true"
            />
            <span>.ass (အရောင်ပါ)</span>
          </button>

          <button
            type="button"
            onClick={() => setShowStylePanel((v) => !v)}
            className={`inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showStylePanel
                ? 'border-gold bg-obsidian text-gold-bright'
                : 'border-line-strong bg-transparent text-ink hover:bg-surface-muted'
            }`}
          >
            <Palette className="h-4 w-4" aria-hidden="true" />
            <span>စာလုံးအရောင်</span>
          </button>

          {onSendToVoice ? (
            <button
              type="button"
              onClick={() => onSendToVoice(result.paragraphs.join('\n\n'))}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface-muted px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-line whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Mic className="h-4 w-4 text-gold-ink" aria-hidden="true" />
              <span>အသံထုတ်မယ်</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={onReset}
            className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-transparent px-4 py-2.5 text-sm font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink whitespace-nowrap shrink-0 sm:ml-auto cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>အသစ်လုပ်မယ်</span>
          </button>
        </div>

        {showStylePanel ? (
          <div className="pt-1">
            <SubtitleStylePanel
              style={subtitleStyle}
              onChange={onSubtitleStyleChange}
              sampleText={scaledCues[0]?.text || result.paragraphs[0]?.slice(0, 54) || result.title}
              onClose={() => setShowStylePanel(false)}
              variant="dark"
            />
          </div>
        ) : null}
      </div>

      {/* View switcher */}
      <div
        role="tablist"
        aria-label="ရလဒ်ကြည့်ရှုရန်"
        className="mt-5 flex items-center gap-1 overflow-x-auto rounded-xl bg-surface-muted p-1"
      >
        {(
          [
            { id: 'script', label: 'ဇာတ်ညွှန်း' },
            { id: 'srt', label: 'SRT စာတန်းထိုး' },
            { id: 'transcript', label: 'မူရင်းစာသား' },
          ] as Array<{ id: ResultTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              setCopied(false);
            }}
            className={`min-h-[40px] flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 sm:text-sm cursor-pointer ${
              activeTab === tab.id
                ? 'bg-obsidian text-gold-bright shadow-xs ring-1 ring-gold/30'
                : 'text-ink-secondary hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="mt-6">
        {activeTab === 'script' ? (
          <article className="space-y-5">
            {result.paragraphs.map((paragraph, idx) => (
              <div key={idx} className="flex gap-3.5">
                <span className="mt-1.5 w-6 shrink-0 font-mono text-xs text-ink-muted tabular-nums">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <p className="myanmar-prose flex-1 text-[15.5px] text-ink sm:text-[16.5px]">
                  {paragraph}
                </p>
              </div>
            ))}
          </article>
        ) : activeTab === 'srt' ? (
          <div className="space-y-4">
            {/* Live Styled Subtitle Preview Strip */}
            <div className="flex min-h-[68px] items-center justify-center rounded-xl bg-gradient-to-br from-[#1f1c18] via-[#12110f] to-[#2b2418] px-4 py-3 text-center">
              <span
                className={`myanmar-prose inline-block max-w-full rounded-lg px-3 py-1 ${subtitleBgClass(subtitleStyle.bgMode)}`}
                style={{
                  color: subtitleStyle.textColor,
                  fontSize: `${Math.max(14, Math.min(26, subtitleStyle.fontSize))}px`,
                  fontWeight: subtitleStyle.bold ? 700 : 400,
                  textShadow: subtitleTextShadow(subtitleStyle),
                  lineHeight: 1.5,
                }}
              >
                {scaledCues[0]?.text || 'မြန်မာ စာတန်းထိုး နမူနာ'}
              </span>
            </div>

            <div className="divide-y divide-line">
              {scaledCues.map((cue, idx) => (
                <div
                  key={cue.index || idx}
                  className="py-3.5 first:pt-0 last:pb-0 sm:flex sm:items-start sm:gap-5"
                >
                  <div className="mb-1 shrink-0 font-mono text-xs text-gold-ink tabular-nums sm:mt-1 sm:w-44">
                    <span>{formatSrtTime(cue.startSec)}</span>
                    <span className="mx-1 text-line-strong">→</span>
                    <span>{formatSrtTime(cue.endSec)}</span>
                  </div>
                  <p className="myanmar-prose flex items-start gap-2 text-[15px] text-ink">
                    <span
                      className="mt-2 h-2 w-2 shrink-0 rounded-full border border-white/25"
                      style={{ backgroundColor: subtitleStyle.textColor }}
                      aria-hidden="true"
                    />
                    <span>{cue.text}</span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-xl bg-canvas p-4 sm:p-5">
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-secondary">
              {result.transcript}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
