import { Clock, Download, Trash2 } from 'lucide-react';
import type { RecapHistoryItem } from '../types/recap';
import {
  formatRelativeBurmese,
  formatRemainingBurmese,
} from '../lib/history';
import { triggerSrtDownload } from '../lib/srt';

interface HistorySectionProps {
  items: RecapHistoryItem[];
  onOpen: (item: RecapHistoryItem) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}

export function HistorySection({
  items,
  onOpen,
  onDelete,
  onClearAll,
}: HistorySectionProps) {
  if (items.length === 0) return null;

  return (
    <section
      aria-labelledby="history-heading"
      className="mt-6 studio-panel rounded-2xl p-5 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3 border-b border-line pb-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <Clock className="h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
          <h2
            id="history-heading"
            className="truncate text-sm font-bold text-ink sm:text-base"
          >
            ၂၄ နာရီအတွင်း ထုတ်ယူထားသည်များ ({items.length})
          </h2>
        </div>

        <button
          type="button"
          onClick={onClearAll}
          className="inline-flex min-h-[36px] shrink-0 items-center rounded-lg px-2.5 py-1 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer whitespace-nowrap"
        >
          အားလုံးရှင်းမယ်
        </button>
      </div>

      <ul className="divide-y divide-line">
        {items.map((item) => {
          const engineLabel =
            item.result.engineUsed === 'assemblyai'
              ? 'AssemblyAI'
              : item.result.engineUsed === 'manual'
                ? 'Manual'
                : 'Gemini';

          return (
            <li
              key={item.id}
              className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
            >
              <button
                type="button"
                onClick={() => onOpen(item)}
                className="min-w-0 flex-1 text-left cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold rounded-md"
              >
                <p className="truncate text-sm font-semibold text-ink group-hover:text-gold-ink transition-colors">
                  {item.result.title}
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted tabular-nums">
                  <span>{formatRelativeBurmese(item.createdAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatRemainingBurmese(item.createdAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{engineLabel}</span>
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    triggerSrtDownload(item.result.srtContent, item.result.title)
                  }
                  aria-label={`${item.result.title} SRT ဒေါင်းလုဒ်လုပ်မယ်`}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-line-strong bg-transparent px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                  <span>.srt</span>
                </button>

                <button
                  type="button"
                  onClick={() => onDelete(item.id)}
                  aria-label={`${item.result.title} ဖျက်မယ်`}
                  className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-rose-500/15 hover:text-rose-300 shrink-0 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <p className="mt-3 text-[11px] leading-relaxed text-ink-muted">
        မှတ်တမ်းများကို သင့်စက်၏ browser ထဲတွင်သာ ၂၄ နာရီ သိမ်းထားပြီး အချိန်ပြည့်ပါက အလိုအလျောက် ဖျက်ပေးပါသည်။
      </p>
    </section>
  );
}
