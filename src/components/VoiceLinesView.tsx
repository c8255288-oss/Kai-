import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Loader2,
  Mic,
  Pencil,
  Play,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { formatDisplayDuration } from '../lib/srt';
import type { VideoPart, VoiceLineItem } from '../types/recap';

interface VoiceLinesViewProps {
  part: VideoPart;
  onUpdatePart: (partId: string, patch: Partial<VideoPart>) => void;
  onOpenEditor: (part: VideoPart) => void;
  onBack: () => void;
}

const VOICE_OPTIONS = [
  { id: 'my-MM-ThihaNeural', label: 'သီဟ (အမျိုးသား · Edge TTS)' },
  { id: 'my-MM-NilarNeural', label: 'နီလာ (အမျိုးသမီး · Edge TTS)' },
  { id: 'dual-mm', label: 'သီဟ + နီလာ (အလှည့်ကျ)' },
  { id: 'en-US-AndrewNeural', label: 'Andrew (English)' },
  { id: 'th-TH-NiwatNeural', label: 'Niwat (Thai)' },
  { id: 'zh-CN-YunxiNeural', label: 'Yunxi (Chinese)' },
];

const LINES_PER_PAGE = 12;

function buildInitialVoiceLines(part: VideoPart): VoiceLineItem[] {
  if (part.voiceLines && part.voiceLines.length > 0) {
    return part.voiceLines;
  }
  if (part.srtCues && part.srtCues.length > 0) {
    return part.srtCues.map((c) => ({
      id: `${part.id}-vl-${c.index}`,
      index: c.index,
      startSec: c.startSec,
      endSec: c.endSec,
      text: c.text,
    }));
  }
  const rawLines = (part.pastedScript || '')
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const span = Math.max(4, part.endSec - part.startSec);
  const totalChars = rawLines.reduce((sum, l) => sum + Math.max(6, l.length), 0) || 1;
  let cursor = 0;
  return rawLines.map((line, idx) => {
    const weight = Math.max(6, line.length) / totalChars;
    const slice = Math.max(1.4, span * weight);
    const startSec = Number(cursor.toFixed(2));
    const endSec =
      idx === rawLines.length - 1
        ? Number(Math.max(startSec + 1, span).toFixed(2))
        : Number(Math.min(span, cursor + slice).toFixed(2));
    cursor = endSec;
    return {
      id: `${part.id}-vl-${idx + 1}`,
      index: idx + 1,
      startSec,
      endSec: Math.max(startSec + 0.8, endSec),
      text: line,
    };
  });
}

export function VoiceLinesView({
  part,
  onUpdatePart,
  onOpenEditor,
  onBack,
}: VoiceLinesViewProps) {
  const [lines, setLines] = useState<VoiceLineItem[]>(() => buildInitialVoiceLines(part));
  const [selectedVoice, setSelectedVoice] = useState<string>('my-MM-ThihaNeural');
  const [page, setPage] = useState(0);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [busyLineId, setBusyLineId] = useState<string | null>(null);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [playingLineId, setPlayingLineId] = useState<string | null>(null);
  const [recordingLineId, setRecordingLineId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const batchStopRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  // Re-sync lines only when switching to a different part
  useEffect(() => {
    setLines(buildInitialVoiceLines(part));
    setPage(0);
    setEditingLineId(null);
    setStatusMsg('');
    setErrorMsg('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part.id]);

  useEffect(() => {
    return () => {
      batchStopRef.current = true;
      audioRef.current?.pause();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const persistLines = (nextLines: VoiceLineItem[]) => {
    setLines(nextLines);
    onUpdatePart(part.id, {
      voiceLines: nextLines,
      pastedScript: nextLines.map((l) => l.text).join('\n\n'),
      srtCues: nextLines.map((l, idx) => ({
        index: idx + 1,
        startSec: l.startSec,
        endSec: l.endSec,
        text: l.text,
      })),
    });
  };

  const completedCount = lines.filter((l) => Boolean(l.audioUrl)).length;
  const totalPages = Math.max(1, Math.ceil(lines.length / LINES_PER_PAGE));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const visibleLines = lines.slice(
    safePage * LINES_PER_PAGE,
    (safePage + 1) * LINES_PER_PAGE
  );
  const allReady = lines.length > 0 && completedCount === lines.length;

  const synthesizeOneLine = async (
    item: VoiceLineItem,
    voiceChoice: string
  ): Promise<{ audioUrl: string; audioMime: string; voiceId: string }> => {
    const resolvedVoice =
      voiceChoice === 'dual-mm'
        ? item.index % 2 === 1
          ? 'my-MM-ThihaNeural'
          : 'my-MM-NilarNeural'
        : voiceChoice;

    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: item.text.trim(),
        voice: resolvedVoice,
        ratePercent: 0,
        pitchHz: 0,
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(err?.error || 'Edge TTS အသံထုတ်၍မရပါ။');
    }
    const blob = await res.blob();
    return {
      audioUrl: URL.createObjectURL(blob),
      audioMime: blob.type || 'audio/mpeg',
      voiceId: resolvedVoice,
    };
  };

  const handleGenerateSingle = async (item: VoiceLineItem) => {
    if (!item.text.trim()) return;
    setErrorMsg('');
    setBusyLineId(item.id);
    try {
      const out = await synthesizeOneLine(item, selectedVoice);
      const next = lines.map((l) =>
        l.id === item.id
          ? {
              ...l,
              audioUrl: out.audioUrl,
              audioMime: out.audioMime,
              source: 'tts' as const,
              voiceId: out.voiceId,
            }
          : l
      );
      persistLines(next);
      setStatusMsg(`စာကြောင်း ${item.index} အသံထုတ်ပြီးပါပြီ ✓`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'အသံထုတ်ရာတွင် အမှားဖြစ်သွားပါသည်။');
    } finally {
      setBusyLineId(null);
    }
  };

  const handleGenerateAll = async () => {
    if (lines.length === 0) return;
    setErrorMsg('');
    setStatusMsg('');
    batchStopRef.current = false;
    setIsBatchRunning(true);

    const working = lines.map((l) => ({ ...l }));
    let madeCount = 0;

    try {
      for (let i = 0; i < working.length; i++) {
        if (batchStopRef.current) break;
        const item = working[i];
        if (item.audioUrl || !item.text.trim()) continue;
        setBusyLineId(item.id);
        setStatusMsg(`အသံထုတ်နေသည်... ${i + 1} / ${working.length}`);
        try {
          const out = await synthesizeOneLine(item, selectedVoice);
          working[i] = {
            ...item,
            audioUrl: out.audioUrl,
            audioMime: out.audioMime,
            source: 'tts',
            voiceId: out.voiceId,
          };
          madeCount++;
          persistLines(working.map((w) => ({ ...w })));
        } catch (err) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : `စာကြောင်း ${item.index} အသံထုတ်၍မရပါ။`
          );
          break;
        }
      }

      if (batchStopRef.current) {
        setStatusMsg('ရပ်တန့်ထားပါသည်။ ထုတ်ပြီးသား အသံများကို သိမ်းဆည်းပေးထားပါသည်။');
      } else if (madeCount > 0) {
        setStatusMsg(`စာကြောင်းအသံ ${madeCount} ကြောင်း ထုတ်ပြီးပါပြီ ✓`);
      } else {
        setStatusMsg('အသံအားလုံး ထုတ်ပြီးသားဖြစ်ပါသည်။');
      }
    } finally {
      setBusyLineId(null);
      setIsBatchRunning(false);
    }
  };

  const handlePlayLine = (item: VoiceLineItem) => {
    if (!item.audioUrl) return;
    if (playingLineId === item.id) {
      audioRef.current?.pause();
      setPlayingLineId(null);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(item.audioUrl);
    audioRef.current = audio;
    audio.onended = () => setPlayingLineId(null);
    audio.onerror = () => {
      setPlayingLineId(null);
      setErrorMsg('အသံဖိုင် ဖွင့်၍မရပါ။');
    };
    setPlayingLineId(item.id);
    audio.play().catch(() => setPlayingLineId(null));
  };

  const handleStartMicRecord = async (item: VoiceLineItem) => {
    setErrorMsg('');
    if (recordingLineId === item.id) {
      // Stop active recording
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('ဤ Browser တွင် မိုက်ခရိုဖုန်း အသံသွင်းစနစ် မပံ့ပိုးပါ။');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      recordedChunksRef.current = [];

      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        if (blob.size > 300) {
          const url = URL.createObjectURL(blob);
          const next = lines.map((l) =>
            l.id === item.id
              ? {
                  ...l,
                  audioUrl: url,
                  audioMime: mimeType,
                  source: 'mic' as const,
                }
              : l
          );
          persistLines(next);
          setStatusMsg(`စာကြောင်း ${item.index} ကိုယ်တိုင် အသံသွင်းပြီးပါပြီ ✓`);
        }
        setRecordingLineId(null);
      };

      setRecordingLineId(item.id);
      setStatusMsg(`စာကြောင်း ${item.index} အသံသွင်းနေသည်... ပြီးပါက “ရပ်မယ်” ကိုနှိပ်ပါ။`);
      recorder.start();
    } catch {
      setErrorMsg('မိုက်ခရိုဖုန်း ခွင့်ပြုချက် မရရှိပါ။ Browser settings တွင် Microphone ဖွင့်ပေးပါ။');
      setRecordingLineId(null);
    }
  };

  const handleSaveEdit = (itemId: string) => {
    const clean = editingDraft.trim();
    if (!clean) {
      setEditingLineId(null);
      return;
    }
    const next = lines.map((l) =>
      l.id === itemId ? { ...l, text: clean } : l
    );
    persistLines(next);
    setEditingLineId(null);
    setStatusMsg('စာသား ပြင်ဆင်ပြီးပါပြီ။ အသံပြန်ထုတ်လိုပါက အသံခလုတ်ကို နှိပ်ပါ။');
  };

  return (
    <div className="space-y-4">
      {/* Summary & Primary CTA Card */}
      <div className="rounded-2xl border border-gold/40 bg-obsidian p-4 sm:p-5 text-stone-100 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-gold-bright">
              အသံထုတ်မယ် ({part.label})
            </h3>
            <p className="mt-0.5 text-xs text-stone-300">
              တစ်ကြောင်းချင်း Edge TTS သို့မဟုတ် ကိုယ်တိုင် မိုက်ဖြင့် အသံသွင်းပြီး Editor သို့ ဆက်သွားပါ။
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-gold/20 px-3 py-1 font-mono text-xs font-bold text-gold-bright tabular-nums">
            {allReady ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
            <span>
              {completedCount} / {lines.length} ပြီး
            </span>
          </span>
        </div>

        {/* Voice Engine Selector */}
        <div>
          <label
            htmlFor="voice-lines-select"
            className="mb-1 block text-[11px] font-medium text-stone-300"
          >
            Edge TTS အသံရွေးချယ်ရန်
          </label>
          <select
            id="voice-lines-select"
            value={selectedVoice}
            onChange={(e) => setSelectedVoice(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-white/20 bg-obsidian-soft px-3 text-xs font-semibold text-white focus:border-gold focus:outline-none"
          >
            {VOICE_OPTIONS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </div>

        {/* Main CTA row */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {isBatchRunning ? (
            <button
              type="button"
              onClick={() => {
                batchStopRef.current = true;
              }}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-red-400/50 bg-red-950/60 px-4 text-sm font-bold text-red-200 cursor-pointer"
            >
              <Square className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>အသံထုတ်မှု ရပ်မယ်</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={lines.length === 0 || allReady}
              onClick={handleGenerateAll}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gold px-4 text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-50 cursor-pointer"
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              <span>
                {allReady
                  ? 'အားလုံး ထုတ်ပြီးပါပြီ ✓'
                  : completedCount > 0
                    ? `ကျန်နေသေးသော (${lines.length - completedCount}) ထုတ်မယ်`
                    : 'အားလုံးထုတ်မယ်'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              const updatedPart: VideoPart = {
                ...part,
                voiceLines: lines,
                pastedScript: lines.map((l) => l.text).join('\n\n'),
                srtCues: lines.map((l, idx) => ({
                  index: idx + 1,
                  startSec: l.startSec,
                  endSec: l.endSec,
                  text: l.text,
                })),
              };
              onOpenEditor(updatedPart);
            }}
            className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold cursor-pointer ${
              allReady
                ? 'bg-gold text-obsidian hover:bg-gold-bright'
                : 'border border-gold/50 bg-white/10 text-gold-bright hover:bg-white/15'
            }`}
          >
            <Clapperboard className="h-4 w-4" aria-hidden="true" />
            <span>Editor ဖွင့်မယ်</span>
          </button>
        </div>

        {/* Status / error feedback */}
        {statusMsg ? (
          <p className="text-xs font-medium text-gold-bright">{statusMsg}</p>
        ) : null}
        {errorMsg ? (
          <p role="alert" className="text-xs font-medium text-red-300">
            {errorMsg}
          </p>
        ) : null}
      </div>

      {/* Empty State */}
      {lines.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface p-6 text-center space-y-3">
          <p className="text-sm text-ink-secondary">
            အသံထုတ်ရန် ဇာတ်ညွှန်းစာကြောင်း မရှိသေးပါ။ Manual AI သို့မဟုတ် Recap မှ စာသား အရင်ထည့်ပေးပါ။
          </p>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-obsidian px-4 text-xs font-bold text-gold-bright cursor-pointer"
          >
            နောက်သို့ ပြန်သွားမယ်
          </button>
        </div>
      ) : (
        <>
          {/* Pagination bar */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage(Math.max(0, safePage - 1))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line-strong text-ink hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
              aria-label="ရှေ့စာမျက်နှာ"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="font-mono text-xs font-bold text-ink tabular-nums">
              {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage(Math.min(totalPages - 1, safePage + 1))}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line-strong text-ink hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
              aria-label="နောက်စာမျက်နှာ"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Line Cards */}
          <div className="space-y-3">
            {visibleLines.map((item) => {
              const isBusy = busyLineId === item.id;
              const isPlaying = playingLineId === item.id;
              const isRecording = recordingLineId === item.id;
              const isEditing = editingLineId === item.id;

              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border bg-surface p-4 space-y-3 shadow-[0_1px_2px_rgba(18,17,15,0.04)] ${
                    item.audioUrl ? 'border-gold/50' : 'border-line'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`flex h-6 min-w-[24px] items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-bold tabular-nums ${
                          item.audioUrl
                            ? 'bg-gold text-obsidian'
                            : 'bg-obsidian text-gold-bright'
                        }`}
                      >
                        {item.index}
                      </span>
                      <span className="font-mono text-[11px] font-medium text-ink-secondary tabular-nums">
                        {formatDisplayDuration(item.startSec)}–{formatDisplayDuration(item.endSec)}
                      </span>
                    </div>
                    {item.audioUrl ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        <Check className="h-3 w-3" aria-hidden="true" />
                        {item.source === 'mic' ? 'ကိုယ်တိုင်သွင်း' : 'TTS'}
                      </span>
                    ) : null}
                  </div>

                  {isEditing ? (
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={editingDraft}
                        onChange={(e) => setEditingDraft(e.target.value)}
                        className="w-full rounded-xl border border-gold bg-canvas px-3 py-2 text-sm leading-relaxed text-ink focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(item.id)}
                          className="min-h-[36px] flex-1 rounded-lg bg-gold text-xs font-bold text-obsidian cursor-pointer"
                        >
                          သိမ်းမယ်
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingLineId(null)}
                          className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-line-strong px-3 text-xs text-ink-secondary cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="myanmar-prose text-sm leading-relaxed text-ink">
                      {item.text}
                    </p>
                  )}

                  {/* 3 Action Buttons matching IMG_20261225_181432_084 / 155 */}
                  <div className="grid grid-cols-3 gap-2">
                    {item.audioUrl ? (
                      <button
                        type="button"
                        onClick={() => handlePlayLine(item)}
                        className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-semibold cursor-pointer ${
                          isPlaying
                            ? 'border-gold bg-obsidian text-gold-bright'
                            : 'border-line-strong bg-canvas text-ink hover:border-gold'
                        }`}
                      >
                        {isPlaying ? (
                          <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span className="truncate">{isPlaying ? 'ရပ်မယ်' : 'နားထောင်မယ်'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy || isBatchRunning}
                        onClick={() => handleGenerateSingle(item)}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-gold/60 bg-gold-tint px-2 text-[11px] font-semibold text-gold-ink hover:bg-gold/20 disabled:opacity-50 cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3 w-3 animate-subtle-spin" aria-hidden="true" />
                        ) : (
                          <Volume2 className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span className="truncate">အသံထုတ်မယ်</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setEditingLineId(item.id);
                        setEditingDraft(item.text);
                      }}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-line-strong bg-canvas px-2 text-[11px] font-semibold text-ink hover:bg-surface-muted cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                      <span className="truncate">စာပြင်မယ်</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleStartMicRecord(item)}
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-semibold cursor-pointer ${
                        isRecording
                          ? 'border-red-500 bg-red-600 text-white'
                          : 'border-line-strong bg-canvas text-ink hover:border-gold'
                      }`}
                    >
                      {isRecording ? (
                        <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                      ) : (
                        <Mic className="h-3 w-3 text-gold-ink" aria-hidden="true" />
                      )}
                      <span className="truncate">
                        {isRecording ? 'ရပ်မယ်' : 'ကိုယ်တိုင်သွင်းမယ်'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
