import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-gold/45 bg-gold/12 px-2.5 py-1 text-[11px] font-bold text-gold-bright transition-colors hover:bg-gold/22 whitespace-nowrap shrink-0 cursor-pointer"
        title="ဖုန်း/စက်ထဲ App အဖြစ် တင်မယ်"
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">App တင်မယ်</span>
        <span className="sm:hidden">Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-gold/45 bg-gold/12 px-2.5 py-1 text-[11px] font-bold text-gold-bright transition-colors hover:bg-gold/22 whitespace-nowrap shrink-0 cursor-pointer"
          title="iPhone / iPad Home Screen ထည့်နည်း"
        >
          <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">App တင်မယ်</span>
          <span className="sm:hidden">Install</span>
        </button>

        {showIOSGuide ? (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label="iOS Install လမ်းညွှန်"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl border border-gold/35 bg-surface p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-base font-bold text-gold-bright">
                  iPhone / iPad App တင်နည်း
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="rounded-lg p-1 text-ink-muted hover:text-ink cursor-pointer"
                  aria-label="ပိတ်မယ်"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <ol className="myanmar-prose mt-3 space-y-2 text-xs text-ink-secondary">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-gold-bright">1.</span>
                  <span>
                    Safari အောက်ခြေရှိ <Share className="inline h-3.5 w-3.5 text-gold-bright mx-0.5" aria-hidden="true" /> <strong>Share</strong> ခလုတ်ကို နှိပ်ပါ။
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-gold-bright">2.</span>
                  <span>
                    အောက်သို့ဆွဲပြီး <strong>Add to Home Screen</strong> ကို ရွေးပါ။
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-gold-bright">3.</span>
                  <span>
                    <strong>Add</strong> နှိပ်လိုက်ပါက Mini Recap ကို App အစစ်လို Fullscreen ဖွင့်သုံးနိုင်ပါပြီ။
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full min-h-[40px] rounded-xl bg-gold text-xs font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
              >
                နားလည်ပါပြီ
              </button>
            </div>
          </div>
        ) : null}
      </>
    );
  }

  return null;
}
