import { Check, Loader2 } from 'lucide-react';
import type { ProgressStage, TranscriptionEngine } from '../types/recap';
import type { InputMode } from './UploadSection';

interface ProcessingSectionProps {
  status: 'idle' | 'processing' | 'done' | 'error';
  stage: ProgressStage;
  percent: number;
  message: string;
  engine: TranscriptionEngine;
  mode: InputMode;
  onCancel: () => void;
}

function stageIndex(stage: ProgressStage): number {
  if (stage === 'downloading' || stage === 'preparing') return 0;
  if (stage === 'transcribing') return 1;
  if (stage === 'writing') return 2;
  if (stage === 'subtitles') return 3;
  if (stage === 'done') return 4;
  return -1;
}

export function ProcessingSection({
  status,
  stage,
  percent,
  message,
  engine,
  mode,
  onCancel,
}: ProcessingSectionProps) {
  const steps: Array<{ id: ProgressStage; label: string }> = [
    {
      id: 'preparing',
      label: mode === 'manual' ? 'စာသား ပြင်ဆင်ခြင်း' : 'ဗီဒီယို / အသံဖိုင် ဖွင့်လို့ရမရ စစ်ခြင်း',
    },
    {
      id: 'transcribing',
      label:
        mode === 'manual'
          ? 'ထည့်သွင်းထားသော စာသား စစ်ဆေးခြင်း'
          : engine === 'assemblyai'
            ? 'AssemblyAI ဖြင့် အသံကို စာသားပြောင်းခြင်း'
            : 'Gemini ဖြင့် အသံကို စာသားပြောင်းခြင်း',
    },
    { id: 'writing', label: 'ဇာတ်လမ်းကို လေ့လာပြီး မြန်မာ Recap ရေးသားခြင်း' },
    { id: 'subtitles', label: 'SRT စာတန်းထိုး ဖန်တီးခြင်း' },
  ];

  const currentIdx = stageIndex(stage);
  const clampedPercent =
    status === 'done'
      ? 100
      : status === 'idle'
        ? 0
        : Math.max(0, Math.min(100, Math.round(percent)));

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clampedPercent / 100);

  return (
    <section
      id="processing"
      aria-labelledby="processing-heading"
      className="scroll-mt-20 studio-panel rounded-2xl p-5 sm:p-6"
    >
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2
          id="processing-heading"
          className="text-base font-bold text-ink sm:text-lg"
        >
          ၂။ လုပ်ဆောင်နေမှု
        </h2>
        <span className="font-mono text-xs font-medium text-ink-secondary tabular-nums">
          {status === 'processing'
            ? 'လုပ်ဆောင်နေသည်'
            : status === 'done'
              ? 'ပြီးစီး'
              : status === 'error'
                ? 'ရပ်ဆိုင်း'
                : 'အဆင်သင့်'}
        </span>
      </div>

      {/* Circular progress ring matching IMG 4 */}
      <div className="mb-4 flex items-center gap-5">
        <div className="relative h-24 w-24 shrink-0">
          <svg
            viewBox="0 0 100 100"
            className="h-full w-full -rotate-90"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={clampedPercent}
            aria-label="Recap ပြုလုပ်မှု တိုးတက်မှု"
          >
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="7"
              className="text-surface-muted"
            />
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className={`transition-[stroke-dashoffset] duration-300 ease-out ${
                status === 'error' ? 'text-rose-400' : 'text-gold'
              }`}
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="font-mono text-xl font-bold text-ink tabular-nums">
              {clampedPercent}%
            </span>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          {status === 'processing' && message ? (
            <p className="text-sm font-semibold leading-relaxed text-gold-ink">
              {message}
            </p>
          ) : status === 'done' ? (
            <p className="text-sm font-semibold leading-relaxed text-ink">
              မြန်မာ Recap ဇာတ်ညွှန်းနှင့် .srt စာတန်းထိုး အဆင်သင့်ဖြစ်ပါပြီ။
            </p>
          ) : status === 'error' ? (
            <p className="text-sm font-semibold leading-relaxed text-rose-300">
              လုပ်ဆောင်မှု ရပ်ဆိုင်းသွားပါသည်။ အပေါ်မှ အကြောင်းအရာကို စစ်ဆေးပြီး ပြန်စမ်းပေးပါ။
            </p>
          ) : (
            <p className="text-sm leading-relaxed text-ink-muted">
              “Recap လုပ်မယ်” နှိပ်ပြီးပါက အဆင့်ဆင့် တိုးတက်မှုကို ဤနေရာတွင် ပြသပေးပါမည်။
            </p>
          )}
        </div>
      </div>

      <ol className="divide-y divide-line/80 border-t border-line/80">
        {steps.map((step, idx) => {
          const isComplete =
            status === 'done' || (status === 'processing' && currentIdx > idx);
          const isActive = status === 'processing' && currentIdx === idx;

          return (
            <li
              key={step.id}
              className="flex min-h-[40px] items-center gap-3 py-2 text-sm"
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-mono tabular-nums ${
                  isComplete
                    ? 'bg-gold text-obsidian font-bold'
                    : isActive
                      ? 'bg-gold-tint text-gold-bright ring-1 ring-gold/70'
                      : 'bg-surface-muted text-ink-muted'
                }`}
              >
                {isComplete ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : isActive ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-subtle-spin"
                    aria-hidden="true"
                  />
                ) : (
                  idx + 1
                )}
              </span>

              <span
                className={
                  isComplete
                    ? 'text-ink font-medium'
                    : isActive
                      ? 'text-ink font-semibold'
                      : 'text-ink-muted'
                }
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>

      {status === 'processing' ? (
        <button
          type="button"
          onClick={onCancel}
          className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-line-strong bg-transparent px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
        >
          အလုပ် ရပ်မယ်
        </button>
      ) : null}
    </section>
  );
}
