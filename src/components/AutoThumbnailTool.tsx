import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertCircle,
  Download,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  pickBestVideoFrames,
  renderStyledThumbnail,
  THUMBNAIL_STYLE_PRESETS,
  triggerDataUrlDownload,
} from '../lib/thumbnail';
import type {
  BestFrameCandidate,
  ThumbnailRatio,
  ThumbnailStylePreset,
} from '../lib/thumbnail';
import { formatDisplayDuration } from '../lib/srt';

interface AutoThumbnailToolProps {
  initialFile: File | null;
  initialTitle?: string;
  initialScript?: string;
}

interface GeneratedCard {
  id: string;
  preset: ThumbnailStylePreset;
  label: string;
  frameTimeSec: number;
  hookText: string;
  dataUrl: string;
}

export function AutoThumbnailTool({
  initialFile,
  initialTitle = '',
  initialScript = '',
}: AutoThumbnailToolProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [file, setFile] = useState<File | null>(initialFile);
  const [ratio, setRatio] = useState<ThumbnailRatio>('9:16');
  const [hookInput, setHookInput] = useState<string>(
    initialTitle.trim().slice(0, 60) || 'မဖြစ်မနေ ကြည့်သင့်တဲ့ အပိုင်း!'
  );
  const [badgeInput, setBadgeInput] = useState<string>('အမိုက်စား');
  const [aiHooks, setAiHooks] = useState<string[]>([]);

  const [scanning, setScanning] = useState(false);
  const [scanPct, setScanPct] = useState(0);
  const [aiBusy, setAiBusy] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [frames, setFrames] = useState<BestFrameCandidate[]>([]);
  const [selectedFrameIdx, setSelectedFrameIdx] = useState<number>(0);
  const [cards, setCards] = useState<GeneratedCard[]>([]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    setFile(picked);
    setFrames([]);
    setCards([]);
    setErrorMsg('');
    e.target.value = '';
  };

  const handleScanBestFrames = async () => {
    if (!file) {
      setErrorMsg('ဗီဒီယိုဖိုင်ကို အရင်ရွေးချယ်ပေးပါ။');
      return;
    }
    setScanning(true);
    setScanPct(0);
    setErrorMsg('');
    try {
      const best = await pickBestVideoFrames(file, 3, 12, setScanPct);
      if (best.length === 0) {
        throw new Error('ဗီဒီယိုမှ frame များကို စကင်န်ဖတ်၍မရပါ။');
      }
      setFrames(best);
      setSelectedFrameIdx(0);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'အကောင်းဆုံး frame များ ရှာ၍မရပါ။'
      );
    } finally {
      setScanning(false);
    }
  };

  const handleGenerateAiHooks = async () => {
    setAiBusy(true);
    setErrorMsg('');
    try {
      const frameBase64 = frames[selectedFrameIdx]?.dataUrl || '';
      const res = await fetch('/api/thumbnail/titles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: initialTitle || file?.name?.replace(/\.[^.]+$/, '') || '',
          script: initialScript,
          frameBase64,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        hooks?: string[];
        badge?: string;
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.hooks) || data.hooks.length === 0) {
        throw new Error(data.error || 'AI ခေါင်းစဉ် ထုတ်၍မရပါ။');
      }
      setAiHooks(data.hooks);
      setHookInput(data.hooks[0]);
      if (data.badge) setBadgeInput(data.badge);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI ခေါင်းစဉ် ထုတ်၍မရပါ။');
    } finally {
      setAiBusy(false);
    }
  };

  useEffect(() => {
    if (frames.length === 0) {
      setCards([]);
      return;
    }
    let alive = true;
    setRendering(true);
    Promise.all(
      THUMBNAIL_STYLE_PRESETS.map(async (preset, idx) => {
        // Pair each style with a distinct top frame if 3 frames exist
        const frame = frames[idx % frames.length];
        const hookForCard = aiHooks[idx] || hookInput;
        const dataUrl = await renderStyledThumbnail(
          frame.dataUrl,
          hookForCard,
          ratio,
          preset.id,
          badgeInput
        );
        return {
          id: `${preset.id}-${ratio}-${idx}`,
          preset: preset.id,
          label: preset.label,
          frameTimeSec: frame.timeSec,
          hookText: hookForCard,
          dataUrl,
        };
      })
    )
      .then((rendered) => {
        if (alive) setCards(rendered);
      })
      .finally(() => {
        if (alive) setRendering(false);
      });
    return () => {
      alive = false;
    };
  }, [frames, ratio, hookInput, badgeInput, aiHooks]);

  const handleDownloadAll = () => {
    cards.forEach((c, idx) => {
      window.setTimeout(() => {
        triggerDataUrlDownload(c.dataUrl, `thumbnail-${c.preset}-${ratio.replace(':', 'x')}.png`);
      }, idx * 250);
    });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gold/30 bg-gold-soft/30 p-3 text-xs leading-relaxed text-ink-secondary">
        <strong className="text-gold-bright">Auto Best-Frame 3 မျိုးရွေး:</strong>{' '}
        ဗီဒီယိုတစ်ခုလုံးကို အလိုအလျောက် စကင်န်ဖတ်ပြီး အကြည်ဆုံး၊ အရောင်အလှဆုံး အခန်း ၃ ခုကို ရွေးကာ Viral Thumbnail Style ၃ မျိုး ထုတ်ပေးပါမယ်။
      </div>

      {/* File & Ratio Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3.5 text-xs font-bold text-ink hover:border-gold cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5 text-gold-bright" />
            <span>{file ? 'ဗီဒီယို ပြောင်း' : 'ဗီဒီယို ရွေးမယ်'}</span>
          </button>
          {file ? (
            <span className="truncate text-xs text-ink-muted">{file.name}</span>
          ) : null}
        </div>

        <div className="inline-flex rounded-xl border border-line-strong bg-canvas p-0.5 text-xs">
          {(['9:16', '3:4', '16:9'] as ThumbnailRatio[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRatio(r)}
              className={`min-h-[34px] rounded-lg px-2.5 font-bold cursor-pointer ${
                ratio === r
                  ? 'bg-gold text-obsidian'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Main Scan Button */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!file || scanning}
          onClick={handleScanBestFrames}
          className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-gold px-4 text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-50 cursor-pointer"
        >
          {scanning ? (
            <Loader2 className="h-4 w-4 animate-subtle-spin" />
          ) : (
            <ImageIcon className="h-4 w-4" />
          )}
          <span>
            {scanning ? `အကောင်းဆုံး 3 ပုံ ရှာနေသည်... ${scanPct}%` : 'Auto Best 3 Frames ရွေးမယ်'}
          </span>
        </button>

        <button
          type="button"
          disabled={aiBusy || (!frames.length && !initialScript && !initialTitle)}
          onClick={handleGenerateAiHooks}
          className="inline-flex min-h-[46px] shrink-0 items-center gap-1.5 rounded-xl border border-gold/60 bg-gold-soft px-3.5 text-xs font-bold text-gold-bright hover:bg-gold/25 disabled:opacity-50 cursor-pointer"
        >
          {aiBusy ? (
            <Loader2 className="h-3.5 w-3.5 animate-subtle-spin" />
          ) : (
            <Wand2 className="h-3.5 w-3.5" />
          )}
          <span>AI ခေါင်းစဉ် ၃ မျိုး</span>
        </button>
      </div>

      {/* Headline & Badge inputs */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="space-y-1 sm:col-span-2">
          <span className="text-[11px] font-semibold text-ink-secondary">
            မြန်မာ ခေါင်းစဉ် (Hook Headline)
          </span>
          <input
            type="text"
            value={hookInput}
            onChange={(e) => {
              setHookInput(e.target.value);
              if (aiHooks.length > 0) setAiHooks([]);
            }}
            placeholder="ဥပမာ — အဆုံးသတ်ကို ဘယ်သူမှ မထင်ထားဘူး!"
            className="min-h-[40px] w-full rounded-xl border border-line-strong bg-canvas px-3 text-xs text-ink focus:border-gold focus:outline-none"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-semibold text-ink-secondary">Badge တံဆိပ်</span>
          <input
            type="text"
            value={badgeInput}
            maxLength={18}
            onChange={(e) => setBadgeInput(e.target.value)}
            placeholder="အမိုက်စား"
            className="min-h-[40px] w-full rounded-xl border border-line-strong bg-canvas px-3 text-xs text-ink focus:border-gold focus:outline-none"
          />
        </label>
      </div>

      {aiHooks.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {aiHooks.map((h, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setHookInput(h)}
              className="rounded-lg border border-gold/40 bg-surface px-2.5 py-1 text-[11px] text-gold-bright hover:bg-gold-soft cursor-pointer"
            >
              #{i + 1}: {h}
            </button>
          ))}
        </div>
      ) : null}

      {errorMsg ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {/* Top 3 Selected Source Frames */}
      {frames.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-bold text-ink-secondary">
            အလိုအလျောက် ရွေးချယ်ထားသော အကောင်းဆုံး Frame ၃ ခု
          </p>
          <div className="grid grid-cols-3 gap-2">
            {frames.map((f, idx) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedFrameIdx(idx)}
                className={`relative overflow-hidden rounded-xl border-2 text-left cursor-pointer ${
                  selectedFrameIdx === idx ? 'border-gold' : 'border-line'
                }`}
              >
                <img
                  src={f.dataUrl}
                  alt={`Best frame ${idx + 1}`}
                  className="aspect-video w-full object-cover"
                />
                <div className="flex items-center justify-between bg-obsidian/90 px-1.5 py-1 text-[10px] font-mono text-ink">
                  <span>{formatDisplayDuration(f.timeSec)}</span>
                  <span className="text-gold-bright">★ {f.score}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* 3 Generated Viral Thumbnail Styles */}
      {cards.length > 0 ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="inline-flex items-center gap-1.5 text-sm font-bold text-gold-bright">
              <Sparkles className="h-4 w-4" />
              <span>Thumbnail 3 မျိုး ({ratio})</span>
            </h4>
            <button
              type="button"
              disabled={rendering}
              onClick={handleDownloadAll}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-obsidian px-3 text-xs font-bold text-gold-bright hover:bg-obsidian-soft cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>3 မျိုးလုံး သိမ်းမယ်</span>
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {cards.map((card) => (
              <div
                key={card.id}
                className="overflow-hidden rounded-2xl border border-line-strong bg-surface p-2 space-y-2"
              >
                <img
                  src={card.dataUrl}
                  alt={card.label}
                  className="w-full rounded-xl bg-obsidian object-contain"
                />
                <div className="flex items-center justify-between gap-1 px-1">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-ink">{card.label}</p>
                    <p className="text-[10px] font-mono text-ink-muted">
                      @{formatDisplayDuration(card.frameTimeSec)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      triggerDataUrlDownload(
                        card.dataUrl,
                        `thumbnail-${card.preset}-${ratio.replace(':', 'x')}.png`
                      )
                    }
                    className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg bg-gold px-2.5 text-[11px] font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
                  >
                    <Download className="h-3 w-3" />
                    <span>PNG</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
