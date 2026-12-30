import { RotateCcw } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  hasContent: boolean;
  isProcessing: boolean;
  onReset: () => void;
  onOpenRecapStudio: () => void;
  onOpenSplitTool: () => void;
  onOpenManualAi: () => void;
}

export function Header({
  hasContent,
  isProcessing,
  onReset,
  onOpenRecapStudio,
  onOpenSplitTool,
  onOpenManualAi,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 h-12 sm:h-14 border-b border-white/8 bg-canvas/85 backdrop-blur-xl">
      <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8">
        <a
          href="#upload"
          className="font-display text-lg font-extrabold tracking-tight text-gold-bright whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold rounded-sm"
        >
          Mini Recap
        </a>

        <nav
          aria-label="အပိုင်းများ"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-ink-secondary"
        >
          <button
            type="button"
            onClick={onOpenRecapStudio}
            className="text-ink hover:text-gold-bright transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer hover:underline underline-offset-8 decoration-gold/70"
          >
            Recap
          </button>
          <button
            type="button"
            onClick={onOpenSplitTool}
            className="hover:text-ink transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer hover:underline underline-offset-8 decoration-gold/60"
          >
            အပိုင်းခွဲ
          </button>
          <button
            type="button"
            onClick={onOpenManualAi}
            className="hover:text-ink transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer hover:underline underline-offset-8 decoration-gold/60"
          >
            Manual AI
          </button>
          <a
            href="#tools"
            className="hover:text-ink transition-colors whitespace-nowrap shrink-0 py-1 hover:underline underline-offset-8 decoration-gold/60"
          >
            ကိရိယာများ
          </a>
          <a
            href="#result"
            className="hover:text-ink transition-colors whitespace-nowrap shrink-0 py-1 hover:underline underline-offset-8 decoration-gold/60"
          >
            ရလဒ်
          </a>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />
          {hasContent && !isProcessing ? (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-gold/40 bg-gold/10 px-3.5 py-1.5 text-xs font-semibold text-gold-bright transition-colors hover:bg-gold/20 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>အသစ်လုပ်မယ်</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenRecapStudio}
              className="inline-flex min-h-[36px] items-center rounded-lg bg-gold px-4 py-1.5 text-xs font-bold text-obsidian transition-colors hover:bg-gold-bright whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
            >
              Recap
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
