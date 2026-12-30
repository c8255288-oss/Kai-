import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Loader2,
  Mic,
  Play,
  Square,
  Users,
  Volume2,
} from 'lucide-react';

export interface TtsVoiceOption {
  id: string;
  name: string;
  subtitle: string;
  sampleText: string;
  group: 'mm' | 'other';
}

export const EDGE_TTS_VOICES: TtsVoiceOption[] = [
  {
    id: 'my-MM-ThihaNeural',
    name: 'သီဟ (Thiha)',
    subtitle: 'မြန်မာ အမျိုးသား · ကြည်လင်ပြတ်သား',
    sampleText: 'မင်္ဂလာပါခင်ဗျာ။ ကျွန်တော် သီဟပါ။ ဒီဗီဒီယိုရဲ့ အဓိကအကြောင်းအရာကို ရှင်းရှင်းလင်းလင်း ပြောပြပေးပါမယ်။',
    group: 'mm',
  },
  {
    id: 'my-MM-NilarNeural',
    name: 'နီလာ (Nilar)',
    subtitle: 'မြန်မာ အမျိုးသမီး · နူးညံ့သာယာ',
    sampleText: 'မင်္ဂလာပါရှင်။ ကျွန်မ နီလာပါ။ နားထောင်ရလွယ်ကူပြီး ကြည်လင်ပြတ်သားတဲ့ အသံနဲ့ ပြောပြပေးပါမယ်။',
    group: 'mm',
  },
  {
    id: 'en-US-AndrewNeural',
    name: 'Andrew',
    subtitle: 'English Male · Clear narrator',
    sampleText: 'Hello, welcome back. Here is a crisp and clear recap of the story.',
    group: 'other',
  },
  {
    id: 'en-US-AvaNeural',
    name: 'Ava',
    subtitle: 'English Female · Natural narrator',
    sampleText: 'Hi there, let me walk you through the highlights in a calm, clear voice.',
    group: 'other',
  },
  {
    id: 'th-TH-NiwatNeural',
    name: 'Niwat',
    subtitle: 'ထိုင်း အမျိုးသား · Clear',
    sampleText: 'สวัสดีครับ ยินดีต้อนรับสู่สรุปเรื่องสั้นๆ ที่ฟังง่ายและชัดเจน',
    group: 'other',
  },
  {
    id: 'zh-CN-YunxiNeural',
    name: 'Yunxi',
    subtitle: 'တရုတ် အမျိုးသား · Narrator',
    sampleText: '你好，欢迎收听清晰流畅的故事解说。',
    group: 'other',
  },
];

interface VoiceStudioPanelProps {
  text: string;
  onTextChange: (val: string) => void;
  audioUrl: string;
  audioMime: string;
  onAudioGenerated: (url: string, mime: string, voiceName: string, blob?: Blob) => void;
}

export function VoiceStudioPanel({
  text,
  onTextChange,
  audioUrl,
  audioMime,
  onAudioGenerated,
}: VoiceStudioPanelProps) {
  const [mode, setMode] = useState<'single' | 'multi'>('single');
  const [voiceId, setVoiceId] = useState<string>('my-MM-ThihaNeural');
  const [speakerMap, setSpeakerMap] = useState<Record<number, 'my-MM-ThihaNeural' | 'my-MM-NilarNeural'>>({});
  const [ratePercent, setRatePercent] = useState<number>(0);
  const [pitchHz, setPitchHz] = useState<number>(0);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [isPreviewing, setIsPreviewing] = useState<boolean>(false);
  const [providerLabel, setProviderLabel] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string>('');

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const activeVoice =
    EDGE_TTS_VOICES.find((v) => v.id === voiceId) ?? EDGE_TTS_VOICES[0];

  const multiLines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 30);

  const getLineSpeaker = (idx: number): 'my-MM-ThihaNeural' | 'my-MM-NilarNeural' => {
    if (speakerMap[idx]) return speakerMap[idx];
    return idx % 2 === 0 ? 'my-MM-ThihaNeural' : 'my-MM-NilarNeural';
  };

  const toggleLineSpeaker = (idx: number) => {
    setSpeakerMap((prev) => ({
      ...prev,
      [idx]: getLineSpeaker(idx) === 'my-MM-ThihaNeural'
        ? 'my-MM-NilarNeural'
        : 'my-MM-ThihaNeural',
    }));
  };

  const handleStopPreview = () => {
    previewAudioRef.current?.pause();
    previewAudioRef.current = null;
    setIsPreviewing(false);
  };

  const handlePreviewVoice = async () => {
    if (isPreviewing) {
      handleStopPreview();
      return;
    }
    setErrorMsg('');
    setIsPreviewing(true);
    try {
      const res =
        mode === 'multi'
          ? await fetch('/api/tts/multi', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                segments: [
                  { text: 'မင်္ဂလာပါခင်ဗျာ။ ကျွန်တော် သီဟပါ။', voice: 'my-MM-ThihaNeural' },
                  { text: 'မင်္ဂလာပါရှင်။ ကျွန်မ နီလာပါ။ အတူတူ ပြောပြပေးပါမယ်။', voice: 'my-MM-NilarNeural' },
                ],
                ratePercent,
                pitchHz,
              }),
            })
          : await fetch('/api/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: activeVoice.sampleText,
                voice: activeVoice.id,
                ratePercent,
                pitchHz,
              }),
            });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'အသံနမူနာ ဖွင့်၍မရပါ။');
      }
      const blob = await res.blob();
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      const audio = new Audio(url);
      previewAudioRef.current = audio;
      audio.onended = () => setIsPreviewing(false);
      audio.onerror = () => setIsPreviewing(false);
      await audio.play();
    } catch (err) {
      setIsPreviewing(false);
      setErrorMsg(err instanceof Error ? err.message : 'အသံနမူနာ ဖွင့်၍မရပါ။');
    }
  };

  const handleGenerate = async () => {
    const clean = text.trim();
    if (!clean) {
      setErrorMsg('အသံထုတ်ရန် စာသားကို အရင်ထည့်ပေးပါ။');
      return;
    }
    if (clean.length > 5000) {
      setErrorMsg('စာသားသည် စာလုံးရေ ၅,၀၀၀ ထက် မကျော်ရပါ။');
      return;
    }

    handleStopPreview();
    setErrorMsg('');
    setIsGenerating(true);

    try {
      const res =
        mode === 'multi'
          ? await fetch('/api/tts/multi', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                segments: multiLines.map((lineText, idx) => ({
                  text: lineText,
                  voice: getLineSpeaker(idx),
                })),
                ratePercent,
                pitchHz,
              }),
            })
          : await fetch('/api/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: clean,
                voice: activeVoice.id,
                ratePercent,
                pitchHz,
              }),
            });

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'အသံထုတ်မှု မအောင်မြင်ပါ။');
      }

      const provider = res.headers.get('X-TTS-Provider') || 'edge';
      setProviderLabel(
        provider === 'edge-multi'
          ? `သီဟ + နီလာ တွဲဖက် · ${multiLines.length} ပိုင်း MP3`
          : provider === 'edge'
            ? 'Edge Neural TTS · 24kHz 96kbps MP3'
            : 'Gemini Studio TTS · 24kHz WAV'
      );

      const blob = await res.blob();
      const nextMime = blob.type || (provider.startsWith('edge') ? 'audio/mpeg' : 'audio/wav');
      const nextUrl = URL.createObjectURL(blob);
      onAudioGenerated(
        nextUrl,
        nextMime,
        mode === 'multi' ? 'သီဟ + နီလာ (Multi-Speaker)' : activeVoice.name,
        blob
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'အသံထုတ်ရာတွင် အမှားဖြစ်သွားပါသည်။');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadAudio = () => {
    if (!audioUrl) return;
    const ext = audioMime.includes('wav') ? 'wav' : 'mp3';
    const anchor = document.createElement('a');
    anchor.href = audioUrl;
    anchor.download = `mini-recap-${mode === 'multi' ? 'thiha-nilar-cast' : activeVoice.id}.${ext}`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  return (
    <div className="space-y-4">
      {/* Mode Switch: Single Voice vs Multi-Speaker Cast */}
      <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-canvas p-1 border border-line">
        <button
          type="button"
          onClick={() => {
            handleStopPreview();
            setMode('single');
          }}
          className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            mode === 'single'
              ? 'bg-obsidian text-gold-bright'
              : 'text-ink-secondary hover:text-ink'
          }`}
        >
          <Mic className="h-3.5 w-3.5" aria-hidden="true" />
          <span>အသံတစ်မျိုး</span>
        </button>
        <button
          type="button"
          onClick={() => {
            handleStopPreview();
            setMode('multi');
          }}
          className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            mode === 'multi'
              ? 'bg-obsidian text-gold-bright'
              : 'text-ink-secondary hover:text-ink'
          }`}
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          <span>သီဟ + နီလာ တွဲဖက်</span>
        </button>
      </div>

      {mode === 'single' ? (
        <div>
          <p className="mb-2 text-xs font-semibold text-ink-secondary">
            မြန်မာ Edge Neural အသံများ (ကြည်လင်ပြတ်သား)
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {EDGE_TTS_VOICES.filter((v) => v.group === 'mm').map((v) => {
              const active = voiceId === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    handleStopPreview();
                    setVoiceId(v.id);
                  }}
                  className={`flex min-h-[60px] items-center gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-gold bg-obsidian text-white'
                      : 'border-line-strong bg-canvas/60 text-ink hover:border-gold'
                  }`}
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                      active ? 'bg-gold text-obsidian' : 'bg-surface text-gold-ink'
                    }`}
                  >
                    <Mic className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className={`text-sm font-bold ${active ? 'text-gold-bright' : 'text-ink'}`}>
                      {v.name}
                    </p>
                    <p className={`text-xs ${active ? 'text-stone-300' : 'text-ink-secondary'}`}>
                      {v.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          <p className="mb-2 mt-3.5 text-xs font-semibold text-ink-secondary">
            အခြားဘာသာ အသံများ
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {EDGE_TTS_VOICES.filter((v) => v.group === 'other').map((v) => {
              const active = voiceId === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    handleStopPreview();
                    setVoiceId(v.id);
                  }}
                  className={`min-h-[42px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'border-gold bg-obsidian text-gold-bright'
                      : 'border-line-strong bg-surface text-ink hover:border-gold'
                  }`}
                >
                  {v.name}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-gold/40 bg-gold-tint/60 p-3.5 text-xs leading-relaxed text-ink">
          <p className="font-bold text-ink">
            Multi-Speaker Voice Cast (သီဟ + နီလာ တွဲဖက်)
          </p>
          <p className="mt-1 text-ink-secondary">
            အောက်က စာသားအပိုဒ်တိုင်းကို အလိုအလျောက် သီဟ နှင့် နီလာ တစ်လှည့်စီ ခွဲပေးထားပါသည်။ စာပိုဒ်ဘေးက ခလုတ်ကို နှိပ်ပြီး အသံပြောင်းနိုင်ပါသည်။
          </p>
        </div>
      )}

      {/* Voice Preview button */}
      <button
        type="button"
        onClick={handlePreviewVoice}
        className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface px-4 py-2 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted cursor-pointer"
      >
        {isPreviewing ? (
          <>
            <Square className="h-3.5 w-3.5 fill-current text-gold-ink" aria-hidden="true" />
            <span>နမူနာ ရပ်မယ်</span>
          </>
        ) : (
          <>
            <Play className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
            <span>
              {mode === 'multi'
                ? 'သီဟ + နီလာ အတွဲနမူနာ နားထောင်မယ်'
                : `${activeVoice.name} အသံနမူနာ နားထောင်မယ်`}
            </span>
          </>
        )}
      </button>

      {/* Clarity & Prosody sliders */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-line bg-canvas/60 p-3.5 sm:grid-cols-2">
        <div>
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="font-medium text-ink-secondary">စကားပြောနှုန်း (Rate)</span>
            <span className="font-mono font-semibold text-gold-ink tabular-nums">
              {ratePercent >= 0 ? `+${ratePercent}%` : `${ratePercent}%`}
            </span>
          </div>
          <input
            type="range"
            min={-20}
            max={30}
            step={5}
            value={ratePercent}
            onChange={(e) => setRatePercent(Number(e.target.value))}
            className="w-full accent-[#d9a441]"
          />
          <div className="mt-1.5 flex gap-1">
            {[
              { label: '0.85x', val: -15 },
              { label: '1.0x', val: 0 },
              { label: '1.1x', val: 10 },
              { label: '1.2x', val: 20 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setRatePercent(p.val)}
                className={`flex-1 rounded-md py-1 font-mono text-[11px] tabular-nums cursor-pointer ${
                  ratePercent === p.val
                    ? 'bg-obsidian text-gold-bright font-semibold'
                    : 'bg-surface text-ink-secondary hover:text-ink'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="font-medium text-ink-secondary">အသံအနိမ့်အမြင့် (Pitch)</span>
            <span className="font-mono font-semibold text-gold-ink tabular-nums">
              {pitchHz >= 0 ? `+${pitchHz}Hz` : `${pitchHz}Hz`}
            </span>
          </div>
          <input
            type="range"
            min={-6}
            max={6}
            step={1}
            value={pitchHz}
            onChange={(e) => setPitchHz(Number(e.target.value))}
            className="w-full accent-[#d9a441]"
          />
          <div className="mt-1.5 flex gap-1">
            {[
              { label: 'နိမ့်', val: -3 },
              { label: 'ပုံမှန်', val: 0 },
              { label: 'မြင့်', val: 3 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setPitchHz(p.val)}
                className={`flex-1 rounded-md py-1 text-[11px] cursor-pointer ${
                  pitchHz === p.val
                    ? 'bg-obsidian text-gold-bright font-semibold'
                    : 'bg-surface text-ink-secondary hover:text-ink'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Textarea */}
      <div>
        <div className="mb-1.5 flex items-baseline justify-between">
          <label htmlFor="tts-text-input" className="text-xs font-semibold text-ink">
            {mode === 'multi' ? 'စာပိုဒ်လိုက် စကားပြောစာသား (Enter ခေါက်ပြီး ခွဲပါ)' : 'အသံထုတ်မည့် စာသား'}
          </label>
          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
            {text.length} / 5,000
          </span>
        </div>
        <textarea
          id="tts-text-input"
          rows={5}
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          placeholder={
            mode === 'multi'
              ? 'တစ်ကြောင်းချင်း ရိုက်ထည့်ပါ (သီဟ နှင့် နီလာ တစ်လှည့်စီ ဖတ်ပေးပါမယ်)...\nဥပမာ - ဒီဇာတ်လမ်းလေးက စိတ်ဝင်စားဖို့ကောင်းပါတယ်။\nဟုတ်ပါတယ်၊ အထူးသဖြင့် အဆုံးပိုင်းက မထင်မှတ်ထားတဲ့ အလှည့်အပြောင်းပါ။'
              : 'သီဟ သို့မဟုတ် နီလာ အသံဖြင့် ဖတ်စေလိုသော မြန်မာစာသားကို ဤနေရာတွင် ထည့်ပါ...'
          }
          className="myanmar-prose w-full rounded-xl border border-line-strong bg-canvas/50 px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30"
        />
      </div>

      {/* Interactive speaker assignment chips in multi mode */}
      {mode === 'multi' && multiLines.length > 0 ? (
        <div className="space-y-1.5 rounded-xl border border-line bg-canvas/50 p-3 max-h-56 overflow-y-auto">
          {multiLines.map((line, idx) => {
            const spk = getLineSpeaker(idx);
            const isThiha = spk === 'my-MM-ThihaNeural';
            return (
              <div
                key={`${idx}-${line.slice(0, 12)}`}
                className="flex items-start gap-2 rounded-lg bg-surface p-2 border border-line"
              >
                <button
                  type="button"
                  onClick={() => toggleLineSpeaker(idx)}
                  className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-bold cursor-pointer ${
                    isThiha
                      ? 'bg-obsidian text-gold-bright'
                      : 'bg-gold text-obsidian'
                  }`}
                >
                  {isThiha ? 'သီဟ' : 'နီလာ'}
                </button>
                <p className="min-w-0 flex-1 text-xs leading-relaxed text-ink">
                  {line}
                </p>
              </div>
            );
          })}
        </div>
      ) : null}

      {errorMsg ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      <button
        type="button"
        disabled={isGenerating || !text.trim()}
        onClick={handleGenerate}
        className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gold px-5 py-2.5 text-sm font-bold text-obsidian transition-colors hover:bg-gold-bright disabled:opacity-50 cursor-pointer"
      >
        {isGenerating ? (
          <>
            <Loader2 className="h-4 w-4 animate-subtle-spin" aria-hidden="true" />
            <span>
              {mode === 'multi'
                ? 'သီဟ + နီလာ အသံတွဲဖက် ထုတ်နေပါသည်...'
                : `${activeVoice.name} အသံ ထုတ်နေပါသည်...`}
            </span>
          </>
        ) : (
          <>
            <Volume2 className="h-4 w-4" aria-hidden="true" />
            <span>
              {mode === 'multi'
                ? `သီဟ + နီလာ အသံထုတ်မယ် (${multiLines.length} ပိုင်း)`
                : `${activeVoice.name} အသံထုတ်မယ်`}
            </span>
          </>
        )}
      </button>

      {audioUrl ? (
        <div className="rounded-xl border border-gold/50 bg-gold-tint p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-ink">
              အသံဖိုင် အဆင်သင့်ဖြစ်ပါပြီ
            </span>
            {providerLabel ? (
              <span className="font-mono text-[11px] text-gold-ink">
                {providerLabel}
              </span>
            ) : null}
          </div>
          <audio src={audioUrl} controls className="w-full" />
          <button
            type="button"
            onClick={handleDownloadAudio}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-obsidian px-4 py-2 text-xs font-bold text-gold-bright hover:bg-obsidian-soft cursor-pointer"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{audioMime.includes('wav') ? '.wav' : '.mp3'} အသံဖိုင် ဒေါင်းလုဒ်လုပ်မယ်</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
