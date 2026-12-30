import { useState } from 'react';
import { Check, CheckCircle2, Copy, ExternalLink, KeyRound, Loader2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { ServerCapabilities } from '../types/recap';

interface ApiSettingsModalProps {
  open: boolean;
  onClose: () => void;
  capabilities: ServerCapabilities;
  onRefreshCapabilities: () => Promise<ServerCapabilities>;
}

export function ApiSettingsModal({
  open,
  onClose,
  capabilities,
  onRefreshCapabilities,
}: ApiSettingsModalProps) {
  const [checking, setChecking] = useState(false);
  const [checkedNote, setCheckedNote] = useState('');
  const [copiedName, setCopiedName] = useState(false);

  if (!open) return null;

  const handleCopyEnvName = async () => {
    try {
      await navigator.clipboard.writeText('ASSEMBLYAI_API_KEY');
      setCopiedName(true);
      window.setTimeout(() => setCopiedName(false), 1800);
    } catch {
      setCopiedName(false);
    }
  };

  const handleRecheck = async () => {
    setChecking(true);
    setCheckedNote('');
    try {
      const next = await onRefreshCapabilities();
      if (next.assemblyAiReady && next.geminiReady) {
        setCheckedNote('အင်ဂျင် ၂ ခုလုံး အဆင်သင့်ဖြစ်ပါပြီ။');
      } else if (next.assemblyAiReady) {
        setCheckedNote('AssemblyAI အဆင်သင့်ဖြစ်ပါပြီ။');
      } else if (next.geminiReady) {
        setCheckedNote('Gemini အဆင်သင့်ဖြစ်ပြီး AssemblyAI Key မတွေ့သေးပါ။');
      } else {
        setCheckedNote('Secrets ထဲတွင် Key မတွေ့သေးပါ။ ထည့်ပြီးပါက ပြန်စစ်ပေးပါ။');
      }
    } catch {
      setCheckedNote('ဆာဗာ အခြေအနေ စစ်ဆေး၍ မရပါ။ ပြန်စမ်းပေးပါ။');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-settings-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-fade-in-up flex max-h-[88svh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-gold/35 bg-surface text-ink shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle for mobile */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-white/20" />
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-gold/30 bg-gold/15 text-gold-bright">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="api-settings-title" className="text-base font-bold text-ink">
                AI Key ချိတ်ဆက်မှု အခြေအနေ
              </h2>
              <p className="text-[11px] text-ink-muted">
                ဆာဗာ Secrets ထဲတွင် လုံခြုံစွာ သိမ်းဆည်းပါသည်
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ပိတ်မယ်"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 py-4">
          {/* Live readiness cards */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-muted/70 px-4 py-3">
              <div className="min-w-0">
                <p className="font-mono text-xs font-semibold text-ink">GEMINI_API_KEY</p>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  Recap ဘာသာပြန်ခြင်း၊ AI စာတန်းနှင့် Caption ထုတ်ခြင်း
                </p>
              </div>
              <span
                className={`inline-flex shrink-0 items-center gap-1 text-xs font-bold whitespace-nowrap ${
                  capabilities.geminiReady ? 'text-emerald-400' : 'text-gold-bright'
                }`}
              >
                {capabilities.geminiReady ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>အဆင်သင့်</span>
                  </>
                ) : (
                  <span>Secrets လို</span>
                )}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-muted/70 px-4 py-3">
              <div className="min-w-0">
                <p className="font-mono text-xs font-semibold text-ink">ASSEMBLYAI_API_KEY</p>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  ဗီဒီယိုရှည်များ အသံမှ စာသားပြောင်းရန် (ပိုမိုမြန်ဆန်)
                </p>
              </div>
              <span
                className={`inline-flex shrink-0 items-center gap-1 text-xs font-bold whitespace-nowrap ${
                  capabilities.assemblyAiReady ? 'text-emerald-400' : 'text-gold-bright'
                }`}
              >
                {capabilities.assemblyAiReady ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>အဆင်သင့်</span>
                  </>
                ) : (
                  <span>Secrets လို</span>
                )}
              </span>
            </div>
          </div>

          {/* Step-by-step secure Secrets setup guide */}
          <div className="rounded-xl border border-gold/30 bg-gold-tint p-4 space-y-2.5 text-xs leading-relaxed text-ink">
            <p className="font-bold text-gold-bright">
              Key ထည့်သွင်းသိမ်းဆည်းရမည့်နေရာ (Server Secrets)
            </p>
            <p className="text-[11px] text-ink-secondary">
              လုံခြုံရေးအရ ဒီ Popup ထဲမှာ Key ရိုက်ထည့်သိမ်းဆည်းသည့်အကွက်ကို မထားထားပါ။ အောက်ပါအတိုင်း ဆာဗာ <strong className="text-ink">Secrets</strong> ထဲမှာ ထည့်သိမ်းပါ —
            </p>
            <ol className="list-decimal space-y-1.5 pl-4 text-ink-secondary">
              <li>
                မျက်နှာပြင် အပေါ်ညာဘက်ထောင့်ရှိ <strong className="text-ink">Settings (⚙️)</strong> ခလုတ်ကို နှိပ်ပါ။
              </li>
              <li>
                <strong className="text-ink">Secrets</strong> အပိုင်းသို့ ဝင်ပြီး နာမည်တွင်{' '}
                <span className="inline-flex items-center gap-1 align-middle">
                  <code className="rounded bg-obsidian px-1.5 py-0.5 font-mono text-[11px] text-gold-bright">
                    ASSEMBLYAI_API_KEY
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyEnvName}
                    aria-label="ASSEMBLYAI_API_KEY နာမည်ကူးမယ်"
                    className="inline-flex h-6 items-center gap-1 rounded border border-gold/40 bg-obsidian/80 px-1.5 text-[10px] font-semibold text-gold-bright hover:bg-obsidian cursor-pointer"
                  >
                    {copiedName ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                        <span>ကူးပြီး</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </span>{' '}
                ဟု ထည့်ပါ။
              </li>
              <li>
                AssemblyAI Dashboard မှ ရရှိသော Key ကို Value အကွက်တွင် ကူးထည့်ပြီး <strong className="text-ink">Save</strong> လုပ်ပါ။ ထို့နောက် အောက်က <strong className="text-ink">“ပြန်စစ်မယ်”</strong> ကို နှိပ်ပါ။
              </li>
            </ol>

            <a
              href="https://www.assemblyai.com/dashboard"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-gold/40 bg-obsidian/70 px-3 text-xs font-semibold text-gold-bright hover:bg-obsidian"
            >
              <span>AssemblyAI Key ယူရန်</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>

          <div className="flex items-start gap-2 text-[11px] leading-relaxed text-ink-muted">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-bright" aria-hidden="true" />
            <span>
              လုံခြုံရေးအရ API Key များကို Browser ထဲတွင် မသိမ်းဆည်းဘဲ ဆာဗာ Secrets ထဲတွင်သာ သိမ်းဆည်းအသုံးပြုပါသည်။ AssemblyAI Key မရှိသေးပါက Gemini AI သို့မဟုတ် Manual AI ကို တိုက်ရိုက်သုံးနိုင်ပါသည်။
            </span>
          </div>

          {checkedNote ? (
            <p className="rounded-lg border border-line bg-surface-muted px-3 py-2 text-xs font-medium text-ink">
              {checkedNote}
            </p>
          ) : null}
        </div>

        <div className="flex items-center gap-2 border-t border-line px-5 py-3.5">
          <button
            type="button"
            disabled={checking}
            onClick={handleRecheck}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-gold px-4 text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-60 cursor-pointer"
          >
            {checking ? (
              <>
                <Loader2 className="h-4 w-4 animate-subtle-spin" aria-hidden="true" />
                <span>စစ်ဆေးနေသည်...</span>
              </>
            ) : (
              <>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>ပြန်စစ်မယ်</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-line-strong bg-surface-muted px-4 text-sm font-medium text-ink hover:bg-surface cursor-pointer"
          >
            ပိတ်မယ်
          </button>
        </div>
      </div>
    </div>
  );
}
