import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Combine,
  Download,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { mergeExportedPartsWithFfmpeg } from '../lib/fastExport';

interface AutoMergePartsCardProps {
  ffmpegReady: boolean;
  defaultTitle?: string;
}

export function AutoMergePartsCard({
  ffmpegReady,
  defaultTitle = 'mini-recap-full',
}: AutoMergePartsCardProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [merging, setMerging] = useState(false);
  const [pct, setPct] = useState(0);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');

  const handlePick = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []).filter(
      (f) => f.type.includes('mp4') || f.name.toLowerCase().endsWith('.mp4')
    );
    if (picked.length > 0) {
      picked.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      setFiles((prev) => [...prev, ...picked].slice(0, 30));
      setErr('');
      setDownloadUrl('');
    }
    e.target.value = '';
  };

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= files.length) return;
    setFiles((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleMerge = async () => {
    if (files.length < 2 || merging) return;
    setMerging(true);
    setPct(2);
    setErr('');
    setMsg('စတင်ပြင်ဆင်နေပါသည်...');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const out = await mergeExportedPartsWithFfmpeg(
        files,
        (meta) => {
          setPct(meta.percent);
          setMsg(meta.message);
        },
        ctrl.signal
      );
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
      const url = URL.createObjectURL(out.blob);
      setDownloadUrl(url);
      setMsg(`အပိုင်း ${files.length} ပိုင်း ပြန်ဆက်ပြီးပါပြီ ✓`);
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setErr(e instanceof Error ? e.message : 'ပြန်ဆက်ရာတွင် အမှားဖြစ်သွားပါသည်။');
      }
    } finally {
      setMerging(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-gold/30 bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="inline-flex items-center gap-1.5 text-sm font-bold text-gold-bright">
            <Combine className="h-4 w-4" aria-hidden="true" />
            <span>MP4 အပိုင်းများ ပြန်ဆက်မယ် (Auto-Merge)</span>
          </h4>
          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-secondary">
            ထုတ်ပြီးသား Part 1, Part 2… `.mp4` ဖိုင်များကို Quality မကျဘဲ စက္ကန့်ပိုင်းအတွင်း တစ်ဖိုင်တည်း ပြန်ဆက်ပေးပါသည်။
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".mp4,video/mp4"
          multiple
          onChange={handlePick}
          className="hidden"
        />
        <button
          type="button"
          disabled={!ffmpegReady || merging}
          onClick={() => inputRef.current?.click()}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-gold/50 bg-gold/15 px-3 text-xs font-bold text-gold-bright hover:bg-gold/25 disabled:opacity-45 cursor-pointer"
        >
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          <span>MP4 ရွေး</span>
        </button>
      </div>

      {!ffmpegReady ? (
        <p className="text-[11px] text-amber-300">
          Server FFmpeg မအဆင်သင့်သေးသဖြင့် Auto-Merge ခေတ္တအသုံးမပြုနိုင်ပါ။
        </p>
      ) : null}

      {files.length > 0 ? (
        <div className="space-y-1.5">
          {files.map((f, i) => (
            <div
              key={`${f.name}-${i}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="font-mono text-[11px] font-bold text-gold-bright">
                  #{i + 1}
                </span>
                <span className="truncate text-ink">{f.name}</span>
                <span className="shrink-0 font-mono text-[10px] text-ink-muted tabular-nums">
                  {(f.size / (1024 * 1024)).toFixed(1)} MB
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={i === 0 || merging}
                  onClick={() => move(i, -1)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line bg-surface text-ink-muted hover:text-ink disabled:opacity-30 cursor-pointer"
                  aria-label="Move up"
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={i === files.length - 1 || merging}
                  onClick={() => move(i, 1)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line bg-surface text-ink-muted hover:text-ink disabled:opacity-30 cursor-pointer"
                  aria-label="Move down"
                >
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={merging}
                  onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line bg-surface text-rose-300 hover:bg-rose-950/40 disabled:opacity-30 cursor-pointer"
                  aria-label="Remove"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {err ? (
        <p className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-xs text-rose-200">
          {err}
        </p>
      ) : null}

      {merging ? (
        <div className="space-y-2 rounded-xl border border-gold/30 bg-canvas p-3">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-gold-bright">
            <span className="inline-flex items-center gap-1.5 truncate">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-subtle-spin" aria-hidden="true" />
              <span className="truncate">{msg}</span>
            </span>
            <span className="font-mono tabular-nums">{pct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
            <div
              className="h-full rounded-full bg-gold transition-all duration-300"
              style={{ width: `${Math.max(4, pct)}%` }}
            />
          </div>
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="min-h-[34px] w-full rounded-lg border border-rose-500/40 bg-rose-950/40 text-xs font-bold text-rose-200 cursor-pointer"
          >
            ရပ်မယ်
          </button>
        </div>
      ) : null}

      {downloadUrl && !merging ? (
        <a
          href={downloadUrl}
          download={`${defaultTitle.replace(/[^\w\u1000-\u109F-]+/g, '-')}-merged.mp4`}
          className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 text-xs font-bold text-obsidian hover:bg-emerald-400"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>ပြန်ဆက်ပြီးသား MP4 ဒေါင်းမယ်</span>
        </a>
      ) : null}

      {files.length >= 2 && !merging ? (
        <button
          type="button"
          disabled={!ffmpegReady}
          onClick={handleMerge}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-gold text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-45 cursor-pointer"
        >
          <Combine className="h-4 w-4" aria-hidden="true" />
          <span>{files.length} ပိုင်း ပြန်ဆက်မယ် (Lossless MP4)</span>
        </button>
      ) : null}
    </div>
  );
}
