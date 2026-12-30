import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Loader2,
  ScanText,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { extractSubtitleFrames, runSubtitleOcr } from '../lib/subtitleOcr';
import type { OcrSubtitleCue } from '../lib/subtitleOcr';
import { captureVideoFrameDataUrl } from '../lib/thumbnail';
import {
  buildSrtContent,
  formatDisplayDuration,
  triggerAssDownload,
  triggerSrtDownload,
} from '../lib/srt';
import type { RecapResult, SrtCue, SubtitleStyleConfig } from '../types/recap';

interface SubtitleOcrToolProps {
  initialFile: File | null;
  subtitleStyle: SubtitleStyleConfig;
  glossary?: string;
  onApplyRecapResult: (recap: RecapResult) => void;
  onDone?: () => void;
}

export function SubtitleOcrTool({
  initialFile,
  subtitleStyle,
  glossary,
  onApplyRecapResult,
  onDone,
}: SubtitleOcrToolProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [file, setFile] = useState<File | null>(initialFile);
  const [previewFrame, setPreviewFrame] = useState<string>('');
  const [yPercent, setYPercent] = useState<number>(76);
  const [heightPercent, setHeightPercent] = useState<number>(16);
  const [intervalSec, setIntervalSec] = useState<number>(2);
  const [targetLang, setTargetLang] = useState<'my' | 'en' | 'th'>('my');

  const [busy, setBusy] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressMsg, setProgressMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [detectedLang, setDetectedLang] = useState('');
  const [summary, setSummary] = useState('');
  const [cues, setCues] = useState<OcrSubtitleCue[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!file) {
      setPreviewFrame('');
      return;
    }
    let alive = true;
    captureVideoFrameDataUrl(file)
      .then((url) => {
        if (alive && url) setPreviewFrame(url);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [file]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    setFile(picked);
    setCues([]);
    setSummary('');
    setErrorMsg('');
    e.target.value = '';
  };

  const handleRunOcr = async () => {
    if (!file) {
      setErrorMsg('ဗီဒီယိုဖိုင်ကို အရင်ရွေးချယ်ပေးပါ။');
      return;
    }
    const ctrl = new AbortController();
    abortRef.current?.abort();
    abortRef.current = ctrl;
    setBusy(true);
    setErrorMsg('');
    setProgressPct(4);
    setProgressMsg('ဗီဒီယိုမှ အသေစာတန်း နေရာကို စစ်ဆေးနေပါသည်...');
    try {
      const frames = await extractSubtitleFrames(file, {
        yPercent,
        heightPercent,
        intervalSec,
        maxFrames: 36,
        signal: ctrl.signal,
        onProgress: (pct, msg) => {
          setProgressPct(pct);
          setProgressMsg(msg);
        },
      });
      if (frames.length === 0) {
        throw new Error('ဗီဒီယိုမှ frame ပုံများ ထုတ်ယူ၍မရပါ။');
      }
      setProgressPct(65);
      setProgressMsg(`Gemini AI ဖြင့် စာတန်း ${frames.length} ပုံကို ဖတ်ပြီး ဘာသာပြန်နေပါသည်...`);
      const res = await runSubtitleOcr(frames, targetLang, intervalSec, ctrl.signal, glossary);
      setDetectedLang(res.detectedLang);
      setSummary(res.summary);
      setCues(res.cues);
      setProgressPct(100);
      setProgressMsg(`ပြီးစီးပါပြီ (${res.cues.length} လိုင်း) ✓`);
      if (res.cues.length === 0) {
        setErrorMsg('ရွေးထားသော အကွက်ထဲတွင် အသေစာတန်း မတွေ့ပါ။ Y နေရာ သို့မဟုတ် အမြင့်ကို ချိန်ပြီး ပြန်စမ်းပေးပါ။');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setProgressMsg('ရပ်တန့်လိုက်ပါပြီ။');
      } else {
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : 'Subtitle OCR မအောင်မြင်ပါ။'
        );
      }
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
      setBusy(false);
    }
  };

  const toSrtCues = (): SrtCue[] =>
    cues.map((c, idx) => ({
      index: idx + 1,
      startSec: c.startSec,
      endSec: c.endSec,
      text: c.translatedText || c.originalText,
      originalText: c.originalText,
    }));

  const handleCopyAll = async () => {
    const text = cues.map((c) => c.translatedText || c.originalText).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setErrorMsg('Clipboard ကူး၍မရပါ။');
    }
  };

  const handleApplyToRecap = () => {
    if (cues.length === 0) return;
    const paragraphs = cues
      .map((c) => (c.translatedText || c.originalText).trim())
      .filter(Boolean);
    const sourceText = cues.map((c) => c.originalText).filter(Boolean).join('\n');
    const lastEnd = cues[cues.length - 1]?.endSec || 60;
    const srtCues = toSrtCues();
    const recap: RecapResult = {
      title: file ? `${file.name.replace(/\.[^.]+$/, '')} (OCR)` : 'Subtitle OCR Recap',
      paragraphs,
      transcript: sourceText || paragraphs.join('\n'),
      detectedLanguage: detectedLang || 'auto',
      durationSec: lastEnd,
      srtCues,
      srtContent: buildSrtContent(srtCues),
      sourceLabel: 'Hardcoded Sub OCR',
      engineUsed: 'gemini',
    };
    onApplyRecapResult(recap);
    onDone?.();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gold/30 bg-gold-soft/30 p-3 text-xs leading-relaxed text-ink-secondary">
        <strong className="text-gold-bright">RedNote / China Drama အသေစာတန်း ဖတ်စနစ်:</strong>{' '}
        ဗီဒီယိုထဲ အသေပါတဲ့ တရုတ်/အင်္ဂလိပ်/ထိုင်း စာတန်းနေရာကို ရွေးလိုက်ရုံနဲ့ AI က စာတန်းကို ဖတ်ပြီး မြန်မာဘာသာ တိုက်ရိုက်ပြန်ပေးပါမယ်။
      </div>

      {/* File picker */}
      <div className="flex flex-wrap items-center gap-2">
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
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-line-strong bg-surface px-4 text-xs font-bold text-ink hover:border-gold cursor-pointer"
        >
          <Upload className="h-4 w-4 text-gold-bright" />
          <span>{file ? 'ဗီဒီယို ပြောင်းရွေးမယ်' : 'ဗီဒီယို ရွေးမယ်'}</span>
        </button>
        {file ? (
          <span className="truncate text-xs text-ink-muted">{file.name}</span>
        ) : null}
      </div>

      {/* Live Scan Band Preview */}
      {previewFrame ? (
        <div className="space-y-2.5">
          <div className="relative overflow-hidden rounded-xl border border-line-strong bg-obsidian">
            <img
              src={previewFrame}
              alt="Subtitle scan preview"
              className="block max-h-[260px] w-full object-contain"
            />
            <div
              style={{
                top: `${yPercent}%`,
                height: `${heightPercent}%`,
              }}
              className="pointer-events-none absolute inset-x-0 border-y-2 border-gold bg-gold/20 shadow-[0_0_24px_rgba(230,179,72,0.3)]"
            >
              <span className="absolute left-2 top-1 rounded bg-obsidian/85 px-1.5 py-0.5 text-[10px] font-bold text-gold-bright">
                OCR Scan Band ({yPercent}% – {Math.min(100, yPercent + heightPercent)}%)
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="flex justify-between text-ink-secondary">
                <span>စာတန်း နေရာ (Y)</span>
                <span className="font-mono text-gold-bright">{yPercent}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={92}
                value={yPercent}
                onChange={(e) => setYPercent(Number(e.target.value))}
                className="w-full accent-[#e6b348]"
              />
            </label>
            <label className="space-y-1">
              <span className="flex justify-between text-ink-secondary">
                <span>အကွက် အမြင့်</span>
                <span className="font-mono text-gold-bright">{heightPercent}%</span>
              </span>
              <input
                type="range"
                min={6}
                max={35}
                value={heightPercent}
                onChange={(e) => setHeightPercent(Number(e.target.value))}
                className="w-full accent-[#e6b348]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-ink-secondary">Frame စစ်ချိန်</span>
              <select
                value={intervalSec}
                onChange={(e) => setIntervalSec(Number(e.target.value))}
                className="min-h-[38px] w-full rounded-lg border border-line-strong bg-canvas px-2.5 text-xs text-ink"
              >
                <option value={1.5}>1.5 စက္ကန့်တိုင်း (အတိအကျဆုံး)</option>
                <option value={2}>2 စက္ကန့်တိုင်း (အကောင်းဆုံး)</option>
                <option value={3}>3 စက္ကန့်တိုင်း (မြန်)</option>
                <option value={5}>5 စက္ကန့်တိုင်း (ဗီဒီယိုရှည်)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-ink-secondary">ပြန်ဆိုမည့် ဘာသာ</span>
              <select
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value as 'my' | 'en' | 'th')}
                className="min-h-[38px] w-full rounded-lg border border-line-strong bg-canvas px-2.5 text-xs text-ink"
              >
                <option value="my">မြန်မာ (Unicode)</option>
                <option value="en">English</option>
                <option value="th">ไทย (Thai)</option>
              </select>
            </label>
          </div>
        </div>
      ) : null}

      {/* Actions */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!file || busy}
          onClick={handleRunOcr}
          className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-gold px-4 text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-50 cursor-pointer"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-subtle-spin" />
          ) : (
            <ScanText className="h-4 w-4" />
          )}
          <span>{busy ? 'စာတန်း ဖတ်နေပါသည်...' : 'အသေစာတန်း ဖတ် & ဘာသာပြန်မယ်'}</span>
        </button>
        {busy ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="inline-flex min-h-[46px] items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 text-xs font-bold text-rose-300 cursor-pointer"
          >
            <X className="h-4 w-4" />
            <span>ရပ်မယ်</span>
          </button>
        ) : null}
      </div>

      {busy || progressMsg ? (
        <div className="space-y-1.5 rounded-xl border border-line bg-surface-raised p-3">
          <div className="flex items-center justify-between text-xs font-medium text-ink">
            <span>{progressMsg}</span>
            <span className="font-mono text-gold-bright">{progressPct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
            <div
              className="h-full rounded-full bg-gold transition-all duration-300"
              style={{ width: `${Math.max(4, progressPct)}%` }}
            />
          </div>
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

      {/* OCR Results */}
      {cues.length > 0 ? (
        <div className="space-y-3 rounded-2xl border border-gold/30 bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-gold-bright">
                တွေ့ရှိသော စာတန်းများ ({cues.length} လိုင်း)
              </h4>
              {detectedLang ? (
                <p className="text-[11px] text-ink-muted">Source Language: {detectedLang}</p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={handleCopyAll}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-line-strong bg-canvas px-2.5 text-xs font-semibold text-ink hover:border-gold cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'ကူးပြီး' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerSrtDownload(
                    buildSrtContent(toSrtCues()),
                    file ? file.name.replace(/\.[^.]+$/, '') : 'ocr-burmese'
                  )
                }
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-line-strong bg-canvas px-2.5 text-xs font-semibold text-ink hover:border-gold cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>SRT</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerAssDownload(
                    toSrtCues(),
                    file ? file.name.replace(/\.[^.]+$/, '') : 'ocr-burmese',
                    subtitleStyle
                  )
                }
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-line-strong bg-canvas px-2.5 text-xs font-semibold text-ink hover:border-gold cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>ASS</span>
              </button>
              <button
                type="button"
                onClick={handleApplyToRecap}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-gold px-3 text-xs font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Recap ထဲသုံးမယ်</span>
              </button>
            </div>
          </div>

          {summary ? (
            <p className="rounded-lg bg-canvas px-3 py-2 text-xs leading-relaxed text-ink-secondary">
              {summary}
            </p>
          ) : null}

          <div className="max-h-[280px] space-y-2 overflow-y-auto pr-1">
            {cues.map((cue, idx) => (
              <div
                key={`${cue.startSec}-${idx}`}
                className="space-y-1 rounded-xl border border-line bg-canvas/70 p-2.5 text-xs"
              >
                <div className="flex items-center justify-between text-[11px] font-mono text-gold-bright">
                  <span>
                    {formatDisplayDuration(cue.startSec)} → {formatDisplayDuration(cue.endSec)}
                  </span>
                  <span className="text-ink-muted">#{idx + 1}</span>
                </div>
                {cue.originalText ? (
                  <p className="text-[11px] text-ink-muted">{cue.originalText}</p>
                ) : null}
                <input
                  type="text"
                  value={cue.translatedText}
                  onChange={(e) => {
                    const next = [...cues];
                    next[idx] = { ...cue, translatedText: e.target.value };
                    setCues(next);
                  }}
                  className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-gold focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
