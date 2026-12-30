import { useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Loader2,
  Mic,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { prepareMediaPayload } from '../lib/audio';
import { formatDisplayDuration } from '../lib/srt';
import type {
  ServerCapabilities,
  TranscriptionEngine,
  VideoPart,
} from '../types/recap';

interface ManualAiSectionProps {
  file: File | null;
  parts: VideoPart[];
  onPartsChange: (parts: VideoPart[]) => void;
  engine: TranscriptionEngine;
  onEngineChange: (engine: TranscriptionEngine) => void;
  capabilities: ServerCapabilities;
  characterNotes: string;
  onCharacterNotesChange: (val: string) => void;
  onConfirmMerge: () => void;
  onProceedToVoiceLines: () => void;
}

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

/**
 * Accepts either plain Burmese paragraphs OR JSON arrays like:
 * [{"id": 1, "text": "..."}, {"id": 2, "text": "..."}]
 * (even when wrapped inside ```json ... ``` markdown fences).
 */
export function parseManualAiPaste(raw: string): {
  script: string;
  lines: string[];
  format: 'json' | 'text';
} {
  const trimmed = raw.trim();
  if (!trimmed) return { script: '', lines: [], format: 'text' };

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  if (candidate.startsWith('[') || candidate.startsWith('{')) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed &&
            typeof parsed === 'object' &&
            Array.isArray((parsed as { lines?: unknown[] }).lines)
          ? (parsed as { lines: unknown[] }).lines
          : null;

      if (arr && arr.length > 0) {
        const extracted = arr
          .map((item) => {
            if (typeof item === 'string') return item.trim();
            if (item && typeof item === 'object') {
              const obj = item as { text?: unknown; line?: unknown; mm?: unknown };
              const val = obj.text ?? obj.mm ?? obj.line ?? '';
              return String(val).trim();
            }
            return '';
          })
          .filter(Boolean);

        if (extracted.length > 0) {
          return {
            script: extracted.join('\n\n'),
            lines: extracted,
            format: 'json',
          };
        }
      }
    } catch {
      // Fall through to plain text parsing
    }
  }

  const paragraphs = trimmed
    .split(/\n{2,}/)
    .flatMap((p) => p.split(/\n+/))
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    script: paragraphs.join('\n\n'),
    lines: paragraphs,
    format: 'text',
  };
}

export function ManualAiSection({
  file,
  parts,
  onPartsChange,
  engine,
  onEngineChange,
  capabilities,
  characterNotes,
  onCharacterNotesChange,
  onConfirmMerge,
  onProceedToVoiceLines,
}: ManualAiSectionProps) {
  const [currentIdx, setCurrentIdx] = useState(0);
  const [reviewingAllDone, setReviewingAllDone] = useState(false);
  const [showEditor, setShowEditor] = useState(false);
  const [showGlossary, setShowGlossary] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [isTranscribingPart, setIsTranscribingPart] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [errorNote, setErrorNote] = useState('');
  const [requestJsonPrompt, setRequestJsonPrompt] = useState(true);

  const safeIdx = Math.max(0, Math.min(currentIdx, Math.max(0, parts.length - 1)));
  const activePart = parts[safeIdx];
  const savedCount = parts.filter((p) => (p.pastedScript || '').trim().length > 0).length;
  const allPartsDone = parts.length > 0 && savedCount === parts.length;
  const showCompletionCard = allPartsDone && !reviewingAllDone;
  const assemblyMissing = engine === 'assemblyai' && !capabilities.assemblyAiReady;

  if (parts.length === 0) {
    return (
      <section
        id="manual-ai"
        aria-labelledby="manual-ai-heading"
        className="scroll-mt-20 rounded-2xl border border-line bg-surface p-5 sm:p-6 shadow-[0_1px_2px_rgba(18,17,15,0.04)]"
      >
        <h2 id="manual-ai-heading" className="text-base font-bold text-ink sm:text-lg">
          Manual AI
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-muted">
          ChatGPT / Gemini App နဲ့ Script ကို ကိုယ်တိုင် အပိုင်းလိုက် တောင်းယူချင်ပါက “အပိုင်းများ” မှ အပိုင်းခွဲပြီး ဤနေရာတွင် Copy / Paste ဖြင့် ဆက်လုပ်နိုင်ပါသည်။
        </p>
      </section>
    );
  }

  const updatePart = (id: string, patch: Partial<VideoPart>) => {
    onPartsChange(parts.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const applyPastedText = (part: VideoPart, rawText: string) => {
    const parsed = parseManualAiPaste(rawText);
    const lines = parsed.lines;
    const span = Math.max(2, part.endSec - part.startSec);
    const totalChars = lines.reduce((sum, l) => sum + Math.max(6, l.length), 0) || 1;
    let cursor = 0;

    const srtCues = lines.map((line, idx) => {
      const weight = Math.max(6, line.length) / totalChars;
      const slice = Math.max(1.2, span * weight);
      const startSec = Number(cursor.toFixed(2));
      const endSec =
        idx === lines.length - 1
          ? Number(Math.max(startSec + 1, span).toFixed(2))
          : Number(Math.min(span, cursor + slice).toFixed(2));
      cursor = endSec;
      return {
        index: idx + 1,
        startSec,
        endSec: Math.max(startSec + 0.8, endSec),
        text: line,
      };
    });

    updatePart(part.id, {
      pastedScript: parsed.script,
      srtCues,
      voiceLines: srtCues.map((c) => ({
        id: `${part.id}-vl-${c.index}`,
        index: c.index,
        startSec: c.startSec,
        endSec: c.endSec,
        text: c.text,
      })),
    });

    return { parsed, count: lines.length };
  };

  const buildPromptForPart = (part: VideoPart, transcriptOverride?: string): string => {
    const prevPart = safeIdx > 0 ? parts[safeIdx - 1] : null;
    const prevSnippet = prevPart?.pastedScript
      ? prevPart.pastedScript.trim().slice(-240)
      : '';
    const transcript = (transcriptOverride ?? part.transcript ?? '').trim();

    const lines: string[] = [
      `သင်သည် မြန်မာနိုင်ငံမှ ကျွမ်းကျင်သော Video Recap Script စာရေးဆရာဖြစ်ပါသည်။`,
      `ဤစကားဝိုင်းတစ်ခုတည်းတွင် အပိုင်းလိုက် Recap ရေးပေးပါ။`,
      ``,
      `အပိုင်း: ${safeIdx + 1} / ${parts.length} (${part.label})`,
      `အချိန်ပိုင်း: ${formatDisplayDuration(part.startSec)} → ${formatDisplayDuration(part.endSec)}`,
    ];

    if (characterNotes.trim()) {
      lines.push(`ဇာတ်ကောင်အမည်နှင့် မှတ်ချက်: ${characterNotes.trim()}`);
    }
    if (prevSnippet) {
      lines.push(`ရှေ့အပိုင်း နောက်ဆုံးအကြောင်းအရာ (အဆက်အစပ်မပြတ်စေရန်): ${prevSnippet}`);
    }

    lines.push(
      ``,
      `လိုအပ်ချက်များ:`,
      `- မြန်မာ Unicode စကားပြောဟန် (တယ်၊ ပါတယ်၊ ဖြစ်သွားတယ်) ဖြင့် သဘာဝကျကျ ရေးပေးပါ။`,
      `- အသံထုတ်ရန်နှင့် စာတန်းထိုးရန် ရှင်းလင်းသော စာကြောင်းတိုလေးများ ခွဲပေးပါ။`
    );

    if (requestJsonPrompt) {
      lines.push(
        `- အောက်ပါ JSON array ပုံစံအတိုင်းသာ ပြန်ဖြေပေးပါ (အပိုစာသား မထည့်ပါနှင့်):`,
        `[{"id": 1, "text": "စာကြောင်း ၁"}, {"id": 2, "text": "စာကြောင်း ၂"}]`
      );
    } else {
      lines.push(`- ခေါင်းစဉ်/နံပါတ်များ မထည့်ဘဲ အသံဖတ်နိုင်မည့် စာပိုဒ်တို (၃ မှ ၆ ပိုဒ်) သီးသန့် ပြန်ပေးပါ။`);
    }

    if (transcript) {
      lines.push(``, `မူရင်း စကားပြောစာသား (Transcript):`, transcript);
    } else {
      lines.push(
        ``,
        `[မူရင်း ဗီဒီယို သို့မဟုတ် Transcript စာသားကို ဤနေရာတွင် ပူးတွဲထည့်ပေးပါ]`
      );
    }

    return lines.join('\n');
  };

  const handleTranscribeCurrentPart = async (): Promise<string | null> => {
    if (!file || !activePart) return null;
    setIsTranscribingPart(true);
    setErrorNote('');
    setStatusNote('');

    try {
      const payload = await prepareMediaPayload(file, activePart.endSec - activePart.startSec, {
        startSec: activePart.startSec,
        endSec: activePart.endSec,
      });

      const res = await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: payload.mode,
          engine,
          base64: payload.base64,
          mimeType: payload.mimeType,
          durationSec: payload.durationSec,
        }),
      });

      const json = (await res.json()) as {
        transcript?: string;
        detectedLanguage?: string;
        error?: string;
      };
      if (!res.ok || !json.transcript) {
        setErrorNote(json.error || 'အသံမှ စာသားထုတ်၍ မရပါ။');
        return null;
      }

      updatePart(activePart.id, { transcript: json.transcript });
      const langNote = json.detectedLanguage ? ` (${json.detectedLanguage})` : '';
      setStatusNote(
        `${engine === 'assemblyai' ? 'AssemblyAI' : 'Gemini AI'}${langNote} ဖြင့် ဤအပိုင်း စာသား ထုတ်ယူပြီးပါပြီ။`
      );
      return json.transcript;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'VIDEO_TOO_LONG') {
        setErrorNote('အသံထုတ်ရန် ဤအပိုင်းသည် ၃ မိနစ်ထက် ရှည်နေပါသည်။ ၃ မိနစ်အောက် အပိုင်းခွဲကို ရွေးပေးပါ။');
      } else if (msg === 'NO_AUDIO_TRACK') {
        setErrorNote('ဤအပိုင်းတွင် စကားပြောအသံ ရှာမတွေ့ပါ။');
      } else {
        setErrorNote('ဤအပိုင်း၏ အသံကို စက်ထဲမှ ခွဲထုတ်၍ မရပါ။');
      }
      return null;
    } finally {
      setIsTranscribingPart(false);
    }
  };

  const handleCopyPrompt = async () => {
    if (!activePart) return;
    setErrorNote('');
    const promptText = buildPromptForPart(activePart);
    const ok = await copyTextSafe(promptText);
    if (ok) {
      setCopiedPrompt(true);
      setStatusNote(
        activePart.transcript
          ? 'Transcript ပါဝင်သော AI Prompt ကို Copy ကူးပြီးပါပြီ။ ChatGPT သို့မဟုတ် Gemini တွင် Paste ချနိုင်ပါသည်။'
          : 'AI Prompt ကို Copy ကူးပြီးပါပြီ။ အပေါ်က “Transcript ထုတ်မယ်” ကို အရင်နှိပ်ပြီးလည်း သုံးနိုင်ပါသည်။'
      );
      window.setTimeout(() => setCopiedPrompt(false), 2500);
    } else {
      setErrorNote('Clipboard သို့ Copy ကူး၍မရပါ။');
    }
  };

  const handlePasteAnswer = async () => {
    if (!activePart) return;
    setErrorNote('');
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setShowEditor(true);
        setErrorNote('Clipboard ထဲတွင် စာသား မရှိပါ။ အောက်က စာသားကွက်ထဲတွင် တိုက်ရိုက် Paste ချပေးပါ။');
        return;
      }
      const { parsed, count } = applyPastedText(activePart, text);
      setStatusNote(
        parsed.format === 'json'
          ? `JSON အဖြေ (${count} စာကြောင်း) ကို အလိုအလျောက် ခွဲထည့်ပြီးပါပြီ ✓`
          : `AI ရဲ့ အဖြေ (${count} စာကြောင်း) ကို ထည့်သွင်းပြီးပါပြီ ✓`
      );
      setShowEditor(false);
    } catch {
      setShowEditor(true);
      setStatusNote('အောက်က စာသားကွက်ထဲတွင် ကိုယ်တိုင် Paste ချပြီး သိမ်းနိုင်ပါသည်။');
    }
  };

  const handleSaveAndNext = () => {
    if (!activePart) return;
    setErrorNote('');
    if (!(activePart.pastedScript || '').trim()) {
      setErrorNote('ရှေ့ဆက်ရန် AI ရဲ့ အဖြေကို အရင် Paste လုပ်ပေးပါ။');
      return;
    }

    if (safeIdx < parts.length - 1) {
      setCurrentIdx(safeIdx + 1);
      setShowEditor(false);
      setStatusNote('');
    } else {
      const nextAllDone = parts.every((p) => (p.pastedScript || '').trim().length > 0);
      if (nextAllDone) {
        setReviewingAllDone(false);
      }
    }
  };

  const activeScriptLen = (activePart?.pastedScript || '').trim().length;
  const activeLineCount =
    activePart?.srtCues?.length ||
    (activePart?.pastedScript || '')
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean).length;

  return (
    <section
      id="manual-ai"
      aria-labelledby="manual-ai-heading"
      className="scroll-mt-20 space-y-4 rounded-2xl border border-line bg-surface p-5 sm:p-6 shadow-[0_1px_2px_rgba(18,17,15,0.04)]"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="manual-ai-heading" className="text-lg font-bold text-ink">
            Manual AI
          </h2>
          <p className="mt-0.5 text-xs text-ink-secondary">
            AssemblyAI / Gemini ဖြင့် စာသားထုတ်ပြီး ChatGPT / Gemini App မှာ Script တောင်းမယ်
          </p>
        </div>

        <span className="font-mono text-xs font-semibold text-gold-ink tabular-nums whitespace-nowrap">
          ပြီးစီး {savedCount} / {parts.length}
        </span>
      </div>

      {/* AssemblyAI / Gemini Engine Switcher inside Split Tool */}
      <div className="rounded-xl border border-line bg-canvas/80 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-ink">အသံမှ စာသားထုတ်မည့် Engine</span>
          <span
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
              engine === 'assemblyai'
                ? capabilities.assemblyAiReady
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
                : capabilities.geminiReady
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
            }`}
          >
            {engine === 'assemblyai'
              ? capabilities.assemblyAiReady
                ? 'AssemblyAI ချိတ်ဆက်ပြီး ✓'
                : 'Key လိုအပ်'
              : capabilities.geminiReady
                ? 'Gemini ချိတ်ဆက်ပြီး ✓'
                : 'Key လိုအပ်'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onEngineChange('assemblyai')}
            className={`min-h-[38px] rounded-lg border px-3 text-xs font-bold transition-colors cursor-pointer ${
              engine === 'assemblyai'
                ? 'border-gold bg-obsidian text-gold-bright'
                : 'border-line-strong bg-surface text-ink hover:bg-surface-muted'
            }`}
          >
            AssemblyAI
          </button>
          <button
            type="button"
            onClick={() => onEngineChange('gemini')}
            className={`min-h-[38px] rounded-lg border px-3 text-xs font-bold transition-colors cursor-pointer ${
              engine === 'gemini'
                ? 'border-gold bg-obsidian text-gold-bright'
                : 'border-line-strong bg-surface text-ink hover:bg-surface-muted'
            }`}
          >
            Gemini AI
          </button>
        </div>

        {assemblyMissing ? (
          <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              AssemblyAI သုံးရန် <strong>Settings &gt; Secrets</strong> တွင်{' '}
              <code className="font-mono font-semibold">ASSEMBLYAI_API_KEY</code>{' '}
              ထည့်သွင်းပေးပါ။ လုံခြုံရေးအရ Key ကို Server ဘက်တွင်သာ သိမ်းဆည်းထားပါသည်။
            </span>
          </div>
        ) : null}
      </div>

      {/* Top quick CTA when at least one part has script */}
      {savedCount > 0 && !showCompletionCard ? (
        <button
          type="button"
          onClick={onProceedToVoiceLines}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-obsidian px-4 text-sm font-bold text-gold-bright hover:bg-obsidian-soft cursor-pointer"
        >
          <Mic className="h-4 w-4" aria-hidden="true" />
          <span>စာသား အတည်ပြုပြီး အသံထုတ်မယ် ({savedCount} / {parts.length})</span>
        </button>
      ) : null}

      {/* Completion View matching IMG 1 */}
      {showCompletionCard ? (
        <div className="space-y-3.5">
          <div className="rounded-xl border border-gold/50 bg-gold-tint p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-obsidian text-gold-bright">
                <Check className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-base font-bold text-ink">
                  အပိုင်းအားလုံး ထည့်ပြီးပါပြီ
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
                  အောက်ကခလုတ်ကို နှိပ်ပြီး <strong>အသံထုတ်မယ် (Edge TTS / ကိုယ်တိုင်သွင်းမယ်)</strong> နှင့် <strong>Video Editor</strong> ဆီသို့ ဆက်သွားပါ။
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onProceedToVoiceLines}
            className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-gold px-5 py-3 text-base font-bold text-obsidian transition-colors hover:bg-gold-bright cursor-pointer"
          >
            <Mic className="h-4 w-4" aria-hidden="true" />
            <span>စာသား အတည်ပြုပြီး ဆက်လုပ်မယ်</span>
          </button>

          <button
            type="button"
            onClick={onConfirmMerge}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-line-strong bg-obsidian px-5 py-2.5 text-sm font-semibold text-gold-bright hover:bg-obsidian-soft cursor-pointer"
          >
            Script နှင့် .srt ရလဒ် ကြည့်မယ်
          </button>

          <button
            type="button"
            onClick={() => setReviewingAllDone(true)}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-line-strong bg-transparent px-5 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-surface-muted cursor-pointer"
          >
            သိမ်းထားတဲ့ စာသား ပြန်စစ်မယ်
          </button>
        </div>
      ) : activePart ? (
        <div>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-bold text-gold-ink tabular-nums">
              အပိုင်း {safeIdx + 1} / {parts.length} ·{' '}
              {activeScriptLen > 0 ? 'သိမ်းပြီး ✓' : 'မထည့်ရသေး'}
            </p>
            <p className="font-mono text-xs text-ink-secondary tabular-nums">
              {formatDisplayDuration(activePart.startSec)} → {formatDisplayDuration(activePart.endSec)}
            </p>
          </div>
          <p className="mb-4 text-xs text-ink-muted">
            အပိုင်းတိုင်းကို AI စကားဝိုင်း တစ်ခုတည်းမှာ ဆက်ပို့ပါ။ JSON array (`[{"{\"id\":1,\"text\":\"...\"}"}]`) နဲ့ ရိုးရိုးစာပိုဒ် နှစ်မျိုးလုံး Paste လက်ခံပါသည်။
          </p>

          {/* Step 1 Card */}
          <div className="mb-4 rounded-xl border border-line bg-canvas/60 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-obsidian font-mono text-xs font-bold text-gold-bright">
                  1
                </span>
                <h3 className="text-sm font-bold text-ink">
                  AI အတွက်စာ Copy ယူပြီး ပို့ပါ
                </h3>
              </div>

              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={requestJsonPrompt}
                  onChange={(e) => setRequestJsonPrompt(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#d9a441]"
                />
                <span>JSON</span>
              </label>
            </div>

            {file && activePart.endSec - activePart.startSec <= 185 ? (
              <button
                type="button"
                disabled={isTranscribingPart}
                onClick={handleTranscribeCurrentPart}
                className="mb-2.5 inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-muted disabled:opacity-50 cursor-pointer"
              >
                {isTranscribingPart ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-subtle-spin" aria-hidden="true" />
                    <span>
                      {engine === 'assemblyai' ? 'AssemblyAI' : 'Gemini'} ဖြင့် စာသားထုတ်နေသည်...
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                    <span>
                      {activePart.transcript
                        ? `Transcript ထပ်ထုတ်မယ် (${engine === 'assemblyai' ? 'AssemblyAI' : 'Gemini'})`
                        : `${engine === 'assemblyai' ? 'AssemblyAI' : 'Gemini'} ဖြင့် အသံစာသားထုတ်မယ်`}
                    </span>
                  </>
                )}
              </button>
            ) : null}

            {activePart.transcript ? (
              <p className="mb-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300">
                ✓ Transcript ရရှိပြီးပါပြီ ({activePart.transcript.length} စာလုံး)
              </p>
            ) : null}

            <button
              type="button"
              onClick={handleCopyPrompt}
              className={`inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors cursor-pointer ${
                copiedPrompt
                  ? 'bg-obsidian text-gold-bright'
                  : 'bg-gold text-obsidian hover:bg-gold-bright'
              }`}
            >
              {copiedPrompt ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Copy ကူးပြီးပါပြီ</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>၁ · AI အတွက်စာ Copy ယူမယ်</span>
                </>
              )}
            </button>

            <div className="mt-3 flex items-center justify-around border-t border-line/70 pt-3 text-xs font-semibold">
              <a
                href="https://chatgpt.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-ink-secondary hover:text-gold-ink"
              >
                <span>ChatGPT</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
              <a
                href="https://gemini.google.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-ink-secondary hover:text-gold-ink"
              >
                <span>Gemini</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          </div>

          {/* Step 2 Card */}
          <div className="mb-4 rounded-xl border border-line bg-canvas/60 p-4">
            <div className="mb-2 flex items-center gap-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-obsidian font-mono text-xs font-bold text-gold-bright">
                2
              </span>
              <h3 className="text-sm font-bold text-ink">
                AI ရဲ့ အဖြေကို Paste လုပ်ပါ
              </h3>
            </div>

            <p className="mb-3 text-xs leading-relaxed text-ink-secondary">
              {activeScriptLen > 0
                ? `✓ AI အဖြေ ထည့်ပြီးပါပြီ (${activeScriptLen} စာလုံး · ${activeLineCount} စာကြောင်း)`
                : 'AI အဖြေ မထည့်ရသေးပါ။ အောက်က “၂ · AI အဖြေ Paste လုပ်မယ်” ကို နှိပ်ပါ။'}
            </p>

            <button
              type="button"
              onClick={handlePasteAnswer}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 py-2 text-sm font-semibold text-ink hover:border-obsidian hover:bg-surface-muted cursor-pointer"
            >
              <ClipboardPaste className="h-4 w-4 text-gold-ink" aria-hidden="true" />
              <span>၂ · AI အဖြေ Paste လုပ်မယ်</span>
            </button>

            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowEditor(!showEditor)}
                className="min-h-[40px] rounded-xl border border-line-strong bg-transparent px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
              >
                စာသားကြည့် / ပြင်မယ်
              </button>
              <button
                type="button"
                disabled={activeScriptLen === 0}
                onClick={() => {
                  updatePart(activePart.id, {
                    pastedScript: '',
                    srtCues: [],
                    voiceLines: [],
                  });
                  setStatusNote('');
                }}
                className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-line-strong bg-transparent px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>ရှင်းမယ်</span>
              </button>
            </div>

            {showEditor ? (
              <textarea
                rows={6}
                value={activePart.pastedScript || ''}
                onChange={(e) => {
                  applyPastedText(activePart, e.target.value);
                }}
                placeholder='[{"id": 1, "text": "..."}] သို့မဟုတ် မြန်မာ Script စာပိုဒ်များကို ဤနေရာတွင် Paste ချပါ...'
                className="mt-3 w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-ink focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/30"
              />
            ) : null}
          </div>

          {statusNote ? (
            <p className="mb-3 text-xs font-medium text-gold-ink">{statusNote}</p>
          ) : null}
          {errorNote ? (
            <p role="alert" className="mb-3 text-xs font-medium text-rose-400">
              {errorNote}
            </p>
          ) : null}

          <button
            type="button"
            onClick={handleSaveAndNext}
            className="inline-flex min-h-[50px] w-full items-center justify-center rounded-xl bg-gold px-5 py-3 text-sm font-bold text-obsidian transition-colors hover:bg-gold-bright cursor-pointer"
          >
            {safeIdx < parts.length - 1
              ? '၃ · သိမ်းပြီး ဆက်သွားမယ်'
              : '၃ · သိမ်းပြီး အတည်ပြုမယ်'}
          </button>

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={safeIdx === 0}
              onClick={() => {
                setCurrentIdx(Math.max(0, safeIdx - 1));
                setShowEditor(false);
                setErrorNote('');
                setStatusNote('');
              }}
              className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-line-strong bg-transparent px-3 text-xs font-medium text-ink hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span>ရှေ့တစ်ပိုင်း</span>
            </button>

            <button
              type="button"
              disabled={safeIdx >= parts.length - 1}
              onClick={() => {
                setCurrentIdx(Math.min(parts.length - 1, safeIdx + 1));
                setShowEditor(false);
                setErrorNote('');
                setStatusNote('');
              }}
              className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-line-strong bg-transparent px-3 text-xs font-medium text-ink hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
            >
              <span>နောက်တစ်ပိုင်း</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Character glossary toggle */}
          <div className="mt-4 border-t border-line pt-3">
            <button
              type="button"
              onClick={() => setShowGlossary(!showGlossary)}
              className="flex w-full items-center justify-between text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer py-1"
            >
              <span>ဇာတ်ကောင်အမည် · နောက်ထပ် (လိုမှသာ)</span>
              {showGlossary ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            {showGlossary ? (
              <textarea
                rows={3}
                value={characterNotes}
                onChange={(e) => onCharacterNotesChange(e.target.value)}
                placeholder="ဥပမာ - မင်းသား: လင်းထက်၊ မင်းသမီး: မေမြတ်၊ အသံနေအသံထား: ရယ်စရာပေါ့ပေါ့ပါးပါး..."
                className="mt-2 w-full rounded-xl border border-line-strong bg-canvas/50 px-3 py-2 text-xs leading-relaxed text-ink focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30"
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
