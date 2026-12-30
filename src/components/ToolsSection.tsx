import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertCircle,
  AudioLines,
  BookUser,
  Check,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Flame,
  Image as ImageIcon,
  Loader2,
  Mic,
  Newspaper,
  Palette,
  Play,
  Plus,
  ScanText,
  Scissors,
  Search,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { VoiceStudioPanel } from './VoiceStudioPanel';
import { SubtitleStylePanel } from './SubtitleStylePanel';
import { SubtitleOcrTool } from './SubtitleOcrTool';
import { AutoThumbnailTool } from './AutoThumbnailTool';
import { CharacterGlossaryTool } from './CharacterGlossaryTool';
import { removeSilenceFromAudioBlob } from '../lib/audio';
import type { SilenceRemoveResult } from '../lib/audio';
import {
  buildSrtContent,
  formatSrtTime,
  scaleCuesBySpeed,
  shiftCues,
  subtitleBgClass,
  subtitleTextShadow,
  triggerAssDownload,
  triggerDualAssDownload,
  triggerDualSrtDownload,
  triggerSrtDownload,
} from '../lib/srt';
import type { RecapResult, ServerCapabilities, SrtCue, SubtitleStyleConfig } from '../types/recap';

export type ActiveToolId =
  | 'none'
  | 'news'
  | 'custom'
  | 'search'
  | 'download'
  | 'srt'
  | 'tts'
  | 'caption'
  | 'silence'
  | 'ocr'
  | 'thumb'
  | 'glossary';

interface ToolsSectionProps {
  activeTool: ActiveToolId;
  onSelectTool: (tool: ActiveToolId) => void;
  onOpenRecapStudio?: () => void;
  onOpenSplitView?: (view: 'entry' | 'parts' | 'wizard' | 'manual' | 'voice' | 'editor') => void;
  onJumpToSplit: () => void;
  onOpenApiGuide?: () => void;
  capabilities?: ServerCapabilities;
  selectedFile?: File | null;
  videoTitle?: string;
  characterNotes?: string;
  onCharacterNotesChange?: (val: string) => void;
  onUpdateResult?: (next: RecapResult) => void;
  result: RecapResult | null;
  speed: number;
  subtitleStyle: SubtitleStyleConfig;
  onSubtitleStyleChange: (next: SubtitleStyleConfig) => void;
  ttsText: string;
  onTtsTextChange: (val: string) => void;
  ttsAudioUrl: string;
  ttsAudioMime: string;
  ttsAudioBlob: Blob | null;
  onTtsAudioGenerated: (url: string, mime: string, voiceName: string, blob?: Blob) => void;
  onApplyGeneratedRecap: (recap: RecapResult) => void;
}

interface SearchHit {
  url: string;
  title: string;
  platform?: 'youtube' | 'bilibili' | 'web';
  videoId?: string;
  thumbnail?: string;
  duration?: string;
  author?: string;
  views?: string;
  embedUrl?: string;
}

interface TitleCaptionResult {
  titles: string[];
  caption: string;
  thumbnailHook: string;
  hashtags: string[];
  platform: string;
}

async function copyText(val: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(val);
    return true;
  } catch {
    return false;
  }
}

export function ToolsSection({
  activeTool,
  onSelectTool,
  onOpenRecapStudio,
  onOpenSplitView,
  onJumpToSplit,
  onOpenApiGuide,
  capabilities,
  selectedFile = null,
  videoTitle = '',
  characterNotes = '',
  onCharacterNotesChange,
  onUpdateResult,
  result,
  speed,
  subtitleStyle,
  onSubtitleStyleChange,
  ttsText,
  onTtsTextChange,
  ttsAudioUrl,
  ttsAudioMime,
  ttsAudioBlob,
  onTtsAudioGenerated,
  onApplyGeneratedRecap,
}: ToolsSectionProps) {
  // News Video state
  const [newsUrl, setNewsUrl] = useState('');
  const [newsDuration, setNewsDuration] = useState(90);
  const [isGeneratingNews, setIsGeneratingNews] = useState(false);
  const [newsError, setNewsError] = useState('');

  // Custom Script state
  const [customTopic, setCustomTopic] = useState('');
  const [customTone, setCustomTone] = useState('ရင်းနှီးသော စကားပြောဟန်');
  const [customDuration, setCustomDuration] = useState(90);
  const [isGeneratingCustom, setIsGeneratingCustom] = useState(false);
  const [customError, setCustomError] = useState('');

  // Video Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchPlatform, setSearchPlatform] = useState<'all' | 'youtube' | 'bilibili'>('all');
  const [isSearching, setIsSearching] = useState(false);
  const [searchSummary, setSearchSummary] = useState('');
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [searchError, setSearchError] = useState('');
  const [previewHit, setPreviewHit] = useState<SearchHit | null>(null);

  // SRT Studio + Dual Subtitles + Timeline Editor state
  const srtFileInputRef = useRef<HTMLInputElement | null>(null);
  const [srtInput, setSrtInput] = useState('');
  const [srtDualMode, setSrtDualMode] = useState(false);
  const [srtTab, setSrtTab] = useState<'translate' | 'editor'>('translate');
  const [translatedCues, setTranslatedCues] = useState<SrtCue[]>([]);
  const [srtTotalCount, setSrtTotalCount] = useState(0);
  const [srtTruncated, setSrtTruncated] = useState(false);
  const [isTranslatingSrt, setIsTranslatingSrt] = useState(false);
  const [srtError, setSrtError] = useState('');
  const [showSrtStylePanel, setShowSrtStylePanel] = useState(false);

  // Title, Caption & Hashtag Generator state
  const [capPlatform, setCapPlatform] = useState<'youtube' | 'facebook' | 'tiktok'>('tiktok');
  const [capTopic, setCapTopic] = useState('');
  const [isGeneratingCap, setIsGeneratingCap] = useState(false);
  const [capError, setCapError] = useState('');
  const [capResult, setCapResult] = useState<TitleCaptionResult | null>(null);
  const [copiedKey, setCopiedKey] = useState('');

  // Silence Remover state (strictly on-device Web Audio)
  const silenceInputRef = useRef<HTMLInputElement | null>(null);
  const [silenceFileName, setSilenceFileName] = useState('');
  const [silenceSourceBlob, setSilenceSourceBlob] = useState<Blob | null>(null);
  const [silenceThresholdDb, setSilenceThresholdDb] = useState(-38);
  const [minSilenceMs, setMinSilenceMs] = useState(400);
  const [isCleaningAudio, setIsCleaningAudio] = useState(false);
  const [silenceError, setSilenceError] = useState('');
  const [silenceOutput, setSilenceOutput] = useState<(SilenceRemoveResult & { url: string }) | null>(null);

  const handleCopy = async (key: string, value: string) => {
    const ok = await copyText(value);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 1800);
    }
  };

  const handleGenerateNews = async () => {
    setNewsError('');
    if (!newsUrl.trim()) {
      setNewsError('သတင်းလင့်ခ်ကို အရင်ထည့်ပေးပါ။');
      return;
    }
    setIsGeneratingNews(true);
    try {
      const res = await fetch('/api/tools/news-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: newsUrl.trim(), durationSec: newsDuration }),
      });
      const json = (await res.json()) as RecapResult & { error?: string };
      if (!res.ok || !json.paragraphs) {
        throw new Error(json.error || 'သတင်းမှ Recap ဖန်တီး၍မရပါ။');
      }
      onApplyGeneratedRecap(json);
    } catch (err) {
      setNewsError(err instanceof Error ? err.message : 'သတင်းဖတ်ရာတွင် အမှားဖြစ်သွားပါသည်။');
    } finally {
      setIsGeneratingNews(false);
    }
  };

  const handleGenerateCustom = async () => {
    setCustomError('');
    if (customTopic.trim().length < 5) {
      setCustomError('ခေါင်းစဉ် သို့မဟုတ် အကြောင်းအရာကို အနည်းဆုံး ၅ လုံးခန့် ထည့်ပေးပါ။');
      return;
    }
    setIsGeneratingCustom(true);
    try {
      const res = await fetch('/api/tools/custom-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: customTopic.trim(),
          tone: customTone,
          durationSec: customDuration,
        }),
      });
      const json = (await res.json()) as RecapResult & { error?: string };
      if (!res.ok || !json.paragraphs) {
        throw new Error(json.error || 'Script ရေးသား၍မရပါ။');
      }
      onApplyGeneratedRecap(json);
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : 'Script ရေးသားရာတွင် အမှားဖြစ်သွားပါသည်။');
    } finally {
      setIsGeneratingCustom(false);
    }
  };

  const handleSearchVideos = async () => {
    setSearchError('');
    if (searchQuery.trim().length < 2) {
      setSearchError('ရှာဖွေလိုသော ခေါင်းစဉ်ကို ထည့်ပေးပါ။');
      return;
    }
    setIsSearching(true);
    setSearchSummary('');
    setSearchResults([]);
    setPreviewHit(null);
    try {
      const res = await fetch('/api/tools/video-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: searchQuery.trim(), platform: searchPlatform }),
      });
      const json = (await res.json()) as {
        summary?: string;
        results?: SearchHit[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || 'ရှာဖွေ၍မရပါ။');
      }
      setSearchSummary(json.summary || '');
      setSearchResults(Array.isArray(json.results) ? json.results : []);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'ရှာဖွေရာတွင် အမှားဖြစ်သွားပါသည်။');
    } finally {
      setIsSearching(false);
    }
  };

  const handleSrtFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setSrtInput(text);
    setTranslatedCues([]);
    setSrtError('');
    e.target.value = '';
  };

  const handleTranslateSrt = async () => {
    setSrtError('');
    setSrtTruncated(false);
    setSrtTotalCount(0);
    if (!srtInput.trim()) {
      setSrtError('.srt ဖိုင်တင်ပါ သို့မဟုတ် စာသားကူးထည့်ပါ။');
      return;
    }
    setIsTranslatingSrt(true);
    try {
      const res = await fetch('/api/tools/translate-srt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ srtText: srtInput, dual: srtDualMode }),
      });
      const json = (await res.json()) as {
        cues?: SrtCue[];
        totalCount?: number;
        truncated?: boolean;
        error?: string;
      };
      if (!res.ok || !Array.isArray(json.cues)) {
        throw new Error(json.error || '.srt ဘာသာပြန်၍မရပါ။');
      }
      setTranslatedCues(json.cues);
      setSrtTotalCount(typeof json.totalCount === 'number' ? json.totalCount : json.cues.length);
      setSrtTruncated(Boolean(json.truncated));
      setSrtTab('editor');
    } catch (err) {
      setSrtError(err instanceof Error ? err.message : '.srt ဘာသာပြန်ရာတွင် အမှားဖြစ်သွားပါသည်။');
    } finally {
      setIsTranslatingSrt(false);
    }
  };

  const handleLoadCurrentSrtIntoEditor = () => {
    if (!result) return;
    setSrtInput(result.srtContent);
    setTranslatedCues(result.srtCues.map((c, idx) => ({ ...c, index: idx + 1 })));
    setSrtTab('editor');
    setSrtError('');
  };

  const handleNudgeCueTime = (
    idx: number,
    field: 'startSec' | 'endSec',
    delta: number
  ) => {
    setTranslatedCues((prev) =>
      prev.map((cue, i) => {
        if (i !== idx) return cue;
        const nextVal = Math.max(0, Number((cue[field] + delta).toFixed(2)));
        if (field === 'startSec') {
          return {
            ...cue,
            startSec: nextVal,
            endSec: Math.max(Number((nextVal + 0.4).toFixed(2)), cue.endSec),
          };
        }
        return {
          ...cue,
          endSec: Math.max(Number((cue.startSec + 0.4).toFixed(2)), nextVal),
        };
      })
    );
  };

  const handleAddCue = () => {
    setTranslatedCues((prev) => {
      const lastEnd = prev[prev.length - 1]?.endSec ?? 0;
      const startSec = Number((lastEnd + 0.2).toFixed(2));
      return [
        ...prev,
        {
          index: prev.length + 1,
          startSec,
          endSec: Number((startSec + 3).toFixed(2)),
          text: '',
          ...(srtDualMode ? { originalText: '' } : {}),
        },
      ];
    });
  };

  const handleDeleteCue = (idx: number) => {
    setTranslatedCues((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((c, i) => ({ ...c, index: i + 1 }))
    );
  };

  const handleGenerateCaption = async () => {
    setCapError('');
    const scriptText = result ? `${result.title}\n\n${result.paragraphs.join('\n\n')}` : '';
    if (!scriptText && capTopic.trim().length < 3) {
      setCapError('အကြောင်းအရာ တိုတိုလေး ရေးထည့်ပါ သို့မဟုတ် Recap တစ်ခု အရင်လုပ်ပေးပါ။');
      return;
    }
    setIsGeneratingCap(true);
    try {
      const res = await fetch('/api/tools/title-caption', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scriptText,
          topic: capTopic.trim(),
          platform: capPlatform,
        }),
      });
      const json = (await res.json()) as TitleCaptionResult & { error?: string };
      if (!res.ok || !Array.isArray(json.titles)) {
        throw new Error(json.error || 'Title နှင့် Hashtag ထုတ်ယူ၍မရပါ။');
      }
      setCapResult(json);
    } catch (err) {
      setCapError(err instanceof Error ? err.message : 'Title ထုတ်ရာတွင် အမှားဖြစ်သွားပါသည်။');
    } finally {
      setIsGeneratingCap(false);
    }
  };

  const handlePickSilenceFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setSilenceSourceBlob(f);
    setSilenceFileName(f.name);
    setSilenceOutput(null);
    setSilenceError('');
    e.target.value = '';
  };

  const handleRunSilenceRemover = async () => {
    if (!silenceSourceBlob) {
      setSilenceError('အသံဖိုင် တင်ပါ သို့မဟုတ် လက်ရှိ TTS အသံကို ရွေးပေးပါ။');
      return;
    }
    setSilenceError('');
    setIsCleaningAudio(true);
    try {
      const res = await removeSilenceFromAudioBlob(
        silenceSourceBlob,
        silenceThresholdDb,
        minSilenceMs
      );
      if (silenceOutput?.url) {
        URL.revokeObjectURL(silenceOutput.url);
      }
      const url = URL.createObjectURL(res.wavBlob);
      setSilenceOutput({ ...res, url });
    } catch {
      setSilenceError('အသံဖိုင်ကို စက်ထဲမှ ဖတ်၍မရပါ။ MP3 သို့မဟုတ် WAV ဖိုင်ဖြင့် ပြန်စမ်းပေးပါ။');
    } finally {
      setIsCleaningAudio(false);
    }
  };

  const handleDownloadTxt = () => {
    if (!result) return;
    const text = `${result.title}\n\n${result.paragraphs.join('\n\n')}`;
    const blob = new Blob([`\uFEFF${text}`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mini-recap-script.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const studioCards: Array<{
    id: 'recap-studio' | 'recap-to-recap' | 'tts' | 'srt' | 'news' | 'custom';
    title: string;
    desc: string;
    badge: string;
    icon: typeof Newspaper;
  }> = [
    {
      id: 'recap-studio',
      title: 'Recap',
      desc: 'မူရင်းဇာတ်လမ်း အနှစ်ချုပ်',
      badge: '4 နာရီ',
      icon: Clapperboard,
    },
    {
      id: 'recap-to-recap',
      title: 'Recap to Recap',
      desc: 'ရှိပြီးသား Recap ပြန်ဖန်တီး',
      badge: '4 နာရီ',
      icon: Eye,
    },
    {
      id: 'tts',
      title: 'Dubbing',
      desc: 'အသံအစားထိုး + Edge TTS',
      badge: '4 နာရီ',
      icon: Mic,
    },
    {
      id: 'srt',
      title: 'Subtitles',
      desc: 'ဗီဒီယို မြန်မာစာတန်း',
      badge: '4 နာရီ',
      icon: Subtitles,
    },
    {
      id: 'news',
      title: 'သတင်း ဗီဒီယို',
      desc: 'သတင်း Link → ဇာတ်ညွှန်း',
      badge: 'AI',
      icon: Newspaper,
    },
    {
      id: 'custom',
      title: 'ကိုယ်ပိုင် ဗီဒီယို',
      desc: 'Script / Topic → ဗီဒီယို',
      badge: 'Script',
      icon: FileText,
    },
  ];

  const quickToolCards: Array<{
    id: ActiveToolId | 'peakcut' | 'split';
    title: string;
    desc: string;
    icon: typeof Newspaper;
  }> = [
    {
      id: 'search',
      title: 'Video Search',
      desc: 'Bilibili / YouTube ဗီဒီယိုရှာ & Preview',
      icon: Search,
    },
    {
      id: 'download',
      title: 'Download',
      desc: 'SRT / ASS / TXT / MP3 သိမ်းမယ်',
      icon: Download,
    },
    {
      id: 'peakcut',
      title: 'AI PeakCut',
      desc: 'အကောင်းဆုံးအပိုင်း AI ဖြတ်',
      icon: Flame,
    },
    {
      id: 'split',
      title: 'ဗီဒီယို အပိုင်းခွဲ',
      desc: 'ဗီဒီယိုရှည် အပိုင်းလိုက်ခွဲ',
      icon: Scissors,
    },
    {
      id: 'srt',
      title: 'SRT Studio',
      desc: 'Dual Sub + Timeline Editor',
      icon: Subtitles,
    },
    {
      id: 'tts',
      title: 'Text to Voice',
      desc: 'သီဟ / နီလာ 5,000 စာလုံး',
      icon: Mic,
    },
    {
      id: 'caption',
      title: 'Title & Caption',
      desc: 'ခေါင်းစဉ် / Hook / Hashtag',
      icon: Sparkles,
    },
    {
      id: 'ocr',
      title: 'Sub OCR & Cover',
      desc: 'အသေစာတန်း ဖတ် + ဘာသာပြန်',
      icon: ScanText,
    },
    {
      id: 'thumb',
      title: 'Auto Thumbnail',
      desc: 'အကောင်းဆုံး 3 Frame & Style',
      icon: ImageIcon,
    },
    {
      id: 'glossary',
      title: 'Name Glossary',
      desc: 'ဇာတ်ကောင်နာမည် ထိန်းသိမ်း',
      icon: BookUser,
    },
    {
      id: 'silence',
      title: 'Silence Remover',
      desc: 'အသံတိတ်နေရာ ဖြတ်ထုတ်',
      icon: AudioLines,
    },
  ];

  const handleCardClick = (id: ActiveToolId | 'peakcut' | 'split' | 'recap-studio' | 'recap-to-recap') => {
    if (id === 'recap-studio') {
      if (onOpenRecapStudio) onOpenRecapStudio();
      else onJumpToSplit();
      return;
    }
    if (id === 'recap-to-recap') {
      if (onOpenSplitView) onOpenSplitView('wizard');
      else onJumpToSplit();
      return;
    }
    if (id === 'peakcut') {
      if (onOpenSplitView) onOpenSplitView('parts');
      else onJumpToSplit();
      return;
    }
    if (id === 'split') {
      onJumpToSplit();
      return;
    }
    onSelectTool(id);
  };

  useEffect(() => {
    if (activeTool === 'none') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSelectTool('none');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeTool, onSelectTool]);

  const hasDualData = translatedCues.some((c) => Boolean(c.originalText?.trim()));
  const activeToolTitle =
    quickToolCards.find((c) => c.id === activeTool)?.title ||
    studioCards.find((c) => c.id === activeTool)?.title ||
    '';

  return (
    <section
      id="tools"
      aria-labelledby="tools-heading"
      className="scroll-mt-20 space-y-6 studio-panel rounded-2xl p-5 sm:p-6"
    >
      {/* Featured Movie Recap Banner */}
      <button
        type="button"
        onClick={() => (onOpenRecapStudio ? onOpenRecapStudio() : onJumpToSplit())}
        className="flex w-full items-start gap-3.5 rounded-2xl border border-gold/40 bg-gradient-to-r from-[#1a150b] via-obsidian to-[#111520] p-4 text-left text-stone-100 transition-all duration-150 hover:border-gold/75 cursor-pointer sm:p-5"
      >
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gold/20 text-gold-bright">
          <Clapperboard className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="tools-heading" className="text-base font-bold text-gold-bright sm:text-lg">
              Movie Recap
            </h2>
            <span className="font-mono text-[11px] font-semibold text-gold-bright/90">
              ၄ နာရီအထိ
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-stone-300 sm:text-sm">
            ၁–၄ နာရီ ရုပ်ရှင်တစ်ကားလုံး → အပိုင်းခွဲ / Intro / Copyright ကာကွယ်မှု နှင့် ၂၄ နာရီ စိတ်ကြိုက် ဘာသာပြန်ထုတ်နိုင်ပါသည်။
          </p>
        </div>
      </button>

      {/* Primary Studios 2x3 Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
        {studioCards.map((card) => {
          const Icon = card.icon;
          const isActive = activeTool === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => handleCardClick(card.id)}
              className={`flex min-h-[112px] flex-col items-start rounded-2xl border p-3.5 text-left transition-all duration-150 hover:-translate-y-0.5 cursor-pointer ${
                isActive
                  ? 'border-gold bg-gold-tint text-white shadow-[0_8px_20px_-10px_rgba(230,179,72,0.45)]'
                  : 'border-line bg-surface-muted/70 text-ink hover:border-gold/55 hover:bg-surface-muted'
              }`}
            >
              <div className="mb-2.5 flex w-full items-center justify-between gap-2">
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                    isActive
                      ? 'bg-gold text-obsidian'
                      : card.id === 'recap-studio' || card.id === 'recap-to-recap'
                        ? 'bg-gold/15 text-gold-bright border border-gold/30'
                        : 'bg-obsidian text-gold-bright border border-white/10'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <span
                  className={`font-mono text-[10px] font-semibold ${
                    isActive ? 'text-gold-bright' : 'text-ink-muted'
                  }`}
                >
                  {card.badge}
                </span>
              </div>
              <p
                className={`text-sm font-bold leading-snug ${
                  isActive ? 'text-gold-bright' : 'text-ink'
                }`}
              >
                {card.title}
              </p>
              <p
                className={`mt-1 text-[11px] leading-snug ${
                  isActive ? 'text-stone-300' : 'text-ink-muted'
                }`}
              >
                {card.desc}
              </p>
            </button>
          );
        })}
      </div>

      {/* Quick Tools Header */}
      <div className="pt-1">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-ink sm:text-lg">
              အမြန်သုံး ကိရိယာများ
            </h3>
            <p className="mt-0.5 text-xs text-ink-secondary">
              YouTube / Bilibili ဗီဒီယိုရှာဖွေ Preview ကြည့်ခြင်း၊ အပိုင်းခွဲ၊ SRT နှင့် Edge TTS စနစ်များကို တစ်နေရာတည်း သုံးနိုင်ပါသည်။
            </p>
          </div>
          {capabilities ? (
            <button
              type="button"
              onClick={onOpenApiGuide}
              className="inline-flex min-h-[34px] flex-wrap items-center gap-2 rounded-lg border border-line-strong bg-surface-muted/80 px-3 py-1 text-[11px] font-medium transition-colors hover:border-gold/60 cursor-pointer"
            >
              <span className={capabilities.geminiReady ? 'text-emerald-400' : 'text-ink-muted'}>
                Gemini {capabilities.geminiReady ? 'အဆင်သင့်' : 'Secrets လို'}
              </span>
              <span aria-hidden="true" className="text-line-strong">·</span>
              <span className={capabilities.assemblyAiReady ? 'text-emerald-400' : 'text-gold-bright'}>
                AssemblyAI {capabilities.assemblyAiReady ? 'အဆင်သင့်' : 'Secrets ထည့်နည်း'}
              </span>
            </button>
          ) : null}
        </div>

        {/* Balanced 2-col mobile / 4-col desktop grid */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          {quickToolCards.map((card) => {
            const Icon = card.icon;
            const isActive = activeTool === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => handleCardClick(card.id)}
                className={`flex min-h-[108px] flex-col items-start rounded-2xl border p-3.5 text-left transition-all duration-150 hover:-translate-y-0.5 cursor-pointer ${
                  isActive
                    ? 'border-gold bg-gold-tint text-white shadow-[0_8px_20px_-10px_rgba(230,179,72,0.45)]'
                    : 'border-line bg-surface-muted/60 text-ink hover:border-gold/55 hover:bg-surface-muted'
                }`}
              >
                <div
                  className={`mb-2.5 flex h-9 w-9 items-center justify-center rounded-xl ${
                    isActive
                      ? 'bg-gold text-obsidian'
                      : card.id === 'search' || card.id === 'tts'
                        ? 'bg-gold/15 text-gold-bright border border-gold/30'
                        : 'bg-obsidian text-gold-bright border border-white/10'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <p
                  className={`text-sm font-bold leading-snug ${
                    isActive ? 'text-gold-bright' : 'text-ink'
                  }`}
                >
                  {card.title}
                </p>
                <p
                  className={`mt-1 text-[11px] leading-snug ${
                    isActive ? 'text-stone-300' : 'text-ink-muted'
                  }`}
                >
                  {card.desc}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active tool workspace — opens immediately on-screen as a bottom-sheet (mobile) / centered modal (desktop) */}
      {activeTool !== 'none' ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="active-tool-modal-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => onSelectTool('none')}
        >
          <div
            className="animate-fade-in-up flex max-h-[88svh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-gold/40 bg-surface text-ink shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-white/20" />
            </div>
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3.5 sm:px-5">
              <h3 id="active-tool-modal-title" className="text-base font-bold text-gold-bright">
                {activeToolTitle}
              </h3>
              <button
                type="button"
                onClick={() => onSelectTool('none')}
                aria-label="ကိရိယာ ပိတ်မယ်"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 sm:p-5">

          {activeTool === 'ocr' ? (
            <SubtitleOcrTool
              initialFile={selectedFile}
              subtitleStyle={subtitleStyle}
              glossary={characterNotes}
              onApplyRecapResult={onApplyGeneratedRecap}
              onDone={() => onSelectTool('none')}
            />
          ) : activeTool === 'glossary' ? (
            <CharacterGlossaryTool
              characterNotes={characterNotes}
              onCharacterNotesChange={(val) => onCharacterNotesChange?.(val)}
              result={result}
              onUpdateResult={onUpdateResult}
              onDone={() => onSelectTool('none')}
            />
          ) : activeTool === 'thumb' ? (
            <AutoThumbnailTool
              initialFile={selectedFile}
              initialTitle={result?.title || videoTitle}
              initialScript={result?.paragraphs?.join('\n\n') || ''}
            />
          ) : activeTool === 'news' ? (
            <div className="space-y-3.5">
              <div>
                <label htmlFor="news-url-input" className="mb-1.5 block text-xs font-semibold text-ink">
                  သတင်းဆောင်းပါး လင့်ခ် (https://...)
                </label>
                <input
                  id="news-url-input"
                  type="url"
                  value={newsUrl}
                  onChange={(e) => setNewsUrl(e.target.value)}
                  placeholder="https://example.com/news-article"
                  className="min-h-[46px] w-full rounded-xl border border-line-strong bg-canvas/50 px-3.5 py-2 text-sm text-ink focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                {[60, 90, 120, 180].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setNewsDuration(sec)}
                    className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium cursor-pointer tabular-nums ${
                      newsDuration === sec
                        ? 'border-gold bg-obsidian text-gold-bright'
                        : 'border-line-strong bg-canvas text-ink'
                    }`}
                  >
                    ~{sec} စက္ကန့်
                  </button>
                ))}
              </div>

              {newsError ? (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
                  <span>{newsError}</span>
                </div>
              ) : null}

              <button
                type="button"
                disabled={isGeneratingNews}
                onClick={handleGenerateNews}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gold px-5 text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-50 cursor-pointer"
              >
                {isGeneratingNews ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-subtle-spin" aria-hidden="true" />
                    <span>သတင်း ဖတ်ပြီး ရေးနေပါသည်...</span>
                  </>
                ) : (
                  <span>သတင်း Recap ဇာတ်ညွှန်း ထုတ်မယ်</span>
                )}
              </button>
            </div>
          ) : activeTool === 'custom' ? (
            <div className="space-y-3.5">
              <div>
                <label htmlFor="custom-topic-input" className="mb-1.5 block text-xs font-semibold text-ink">
                  ခေါင်းစဉ် သို့မဟုတ် ကိုယ်ပိုင် Script အကြမ်း
                </label>
                <textarea
                  id="custom-topic-input"
                  rows={4}
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder="ဥပမာ - ရန်ကုန်မြို့က လူငယ်တစ်ယောက် ဖုန်းတစ်လုံးတည်းနဲ့ ဗီဒီယိုလုပ်ပြီး အောင်မြင်လာတဲ့ အကြောင်း..."
                  className="w-full rounded-xl border border-line-strong bg-canvas/50 px-3.5 py-2.5 text-sm leading-relaxed text-ink focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                {[
                  'ရင်းနှီးသော စကားပြောဟန်',
                  'သတင်းကြေညာဟန်',
                  'ဟာသ / ပေါ့ပေါ့ပါးပါး',
                  'စိတ်လှုပ်ရှားဖွယ် ဇာတ်လမ်းဟန်',
                ].map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    onClick={() => setCustomTone(tone)}
                    className={`min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                      customTone === tone
                        ? 'border-gold bg-obsidian text-gold-bright'
                        : 'border-line-strong bg-canvas text-ink'
                    }`}
                  >
                    {tone}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                {[60, 90, 120, 180].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setCustomDuration(sec)}
                    className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium cursor-pointer tabular-nums ${
                      customDuration === sec
                        ? 'border-gold bg-gold text-obsidian font-semibold'
                        : 'border-line-strong bg-canvas text-ink'
                    }`}
                  >
                    ~{sec} စက္ကန့်
                  </button>
                ))}
              </div>

              {customError ? (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
                  <span>{customError}</span>
                </div>
              ) : null}

              <button
                type="button"
                disabled={isGeneratingCustom}
                onClick={handleGenerateCustom}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gold px-5 text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-50 cursor-pointer"
              >
                {isGeneratingCustom ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-subtle-spin" aria-hidden="true" />
                    <span>ဇာတ်ညွှန်း ရေးသားနေပါသည်...</span>
                  </>
                ) : (
                  <span>ကိုယ်ပိုင် Recap ဇာတ်ညွှန်း ထုတ်မယ်</span>
                )}
              </button>
            </div>
          ) : activeTool === 'caption' ? (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-ink-secondary">
                {result
                  ? `လက်ရှိ Recap (“${result.title}”) မှ ဆွဲဆောင်မှုရှိသော ခေါင်းစဉ် ၃ ခု၊ Caption၊ Thumbnail Hook နှင့် Hashtag များ ထုတ်ပေးပါမည်။`
                  : 'Recap တစ်ခု အရင်လုပ်ထားပါက အလိုအလျောက် ဆွဲယူပေးပါမည်။ သို့မဟုတ် အောက်တွင် အကြောင်းအရာ တိုတိုလေး ရေးထည့်ပါ။'}
              </p>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'tiktok', label: 'TikTok' },
                    { id: 'facebook', label: 'Facebook' },
                    { id: 'youtube', label: 'YouTube' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setCapPlatform(p.id)}
                    className={`min-h-[38px] rounded-lg border text-xs font-bold cursor-pointer ${
                      capPlatform === p.id
                        ? 'border-gold bg-obsidian text-gold-bright'
                        : 'border-line-strong bg-canvas text-ink'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={capTopic}
                onChange={(e) => setCapTopic(e.target.value)}
                placeholder={result ? 'ထပ်ဖြည့်လိုသော ခေါင်းစဉ် (မဖြစ်မနေမဟုတ်)' : 'အကြောင်းအရာ (ဥပမာ - တရုတ်ဇာတ်လမ်းတွဲ အပိုင်း ၁ အကျဉ်း)'}
                className="min-h-[44px] w-full rounded-xl border border-line-strong bg-canvas/50 px-3.5 text-sm text-ink focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30"
              />

              {capError ? (
                <p role="alert" className="text-xs font-medium text-rose-400">
                  {capError}
                </p>
              ) : null}

              <button
                type="button"
                disabled={isGeneratingCap}
                onClick={handleGenerateCaption}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gold px-5 text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-50 cursor-pointer"
              >
                {isGeneratingCap ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-subtle-spin" aria-hidden="true" />
                    <span>ခေါင်းစဉ်နှင့် Hashtag ထုတ်နေပါသည်...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Title / Caption / Hashtag ထုတ်မယ်</span>
                  </>
                )}
              </button>

              {capResult ? (
                <div className="space-y-3 border-t border-line pt-4">
                  {/* Thumbnail Hook */}
                  <div className="rounded-xl border border-gold/50 bg-obsidian p-3.5 text-white flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold text-gold-bright">Thumbnail Hook</p>
                      <p className="mt-0.5 text-base font-bold">{capResult.thumbnailHook}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('hook', capResult.thumbnailHook)}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2.5 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
                    >
                      {copiedKey === 'hook' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedKey === 'hook' ? 'ကူးပြီး' : 'ကူး'}</span>
                    </button>
                  </div>

                  {/* 3 Catchy Titles */}
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-ink">ဆွဲဆောင်မှုရှိသော ခေါင်းစဉ်များ</p>
                    {capResult.titles.map((title, idx) => (
                      <div
                        key={`${idx}-${title.slice(0, 12)}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas/60 px-3.5 py-2.5"
                      >
                        <p className="text-sm font-medium text-ink">{title}</p>
                        <button
                          type="button"
                          onClick={() => handleCopy(`title-${idx}`, title)}
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-line-strong bg-surface px-2.5 text-xs font-semibold text-ink cursor-pointer"
                        >
                          {copiedKey === `title-${idx}` ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedKey === `title-${idx}` ? 'ကူးပြီး' : 'ကူး'}</span>
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Post Caption */}
                  <div className="rounded-xl border border-line bg-canvas/60 p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-ink">Post Caption</p>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy('caption', `${capResult.caption}\n\n${capResult.hashtags.join(' ')}`)
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-line-strong bg-surface px-2.5 text-[11px] font-semibold text-ink cursor-pointer"
                      >
                        {copiedKey === 'caption' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedKey === 'caption' ? 'ကူးပြီး' : 'Hashtag ပါ ကူး'}</span>
                      </button>
                    </div>
                    <p className="text-sm leading-relaxed text-ink whitespace-pre-wrap">
                      {capResult.caption}
                    </p>
                    <p className="text-xs font-medium text-gold-ink break-words">
                      {capResult.hashtags.join(' ')}
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          ) : activeTool === 'silence' ? (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-ink-secondary">
                အသံဖိုင်ထဲက ရှည်ကြာတဲ့ အသံတိတ်နေရာတွေကို စက်ထဲမှာပဲ (Server ပေါ် မတင်ဘဲ) အလိုအလျောက် ဖြတ်ထုတ်ပြီး ပိုမိုသွက်လက်တဲ့ <code>.wav</code> အသံဖိုင် ပြန်ထုတ်ပေးပါသည်။
              </p>

              <input
                ref={silenceInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg"
                onChange={handlePickSilenceFile}
                className="sr-only"
              />

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => silenceInputRef.current?.click()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-line-strong bg-canvas px-4 text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                  <span>{silenceFileName ? `ဖိုင်ပြောင်း: ${silenceFileName}` : 'အသံဖိုင် တင်မယ်'}</span>
                </button>
                {ttsAudioBlob ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSilenceSourceBlob(ttsAudioBlob);
                      setSilenceFileName('လက်ရှိ TTS အသံဖိုင်');
                      setSilenceOutput(null);
                      setSilenceError('');
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-gold bg-gold-tint px-4 text-xs font-bold text-gold-ink cursor-pointer"
                  >
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>လက်ရှိ TTS အသံ သုံးမယ်</span>
                  </button>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-line bg-canvas/60 p-3.5 sm:grid-cols-2 text-xs">
                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="font-medium text-ink-secondary">အသံတိတ် သတ်မှတ်ချက် (dB)</span>
                    <span className="font-mono font-semibold text-gold-ink tabular-nums">
                      {silenceThresholdDb} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-48}
                    max={-24}
                    step={2}
                    value={silenceThresholdDb}
                    onChange={(e) => setSilenceThresholdDb(Number(e.target.value))}
                    className="w-full accent-[#d9a441]"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between">
                    <span className="font-medium text-ink-secondary">အနည်းဆုံး အသံတိတ်ချိန်</span>
                    <span className="font-mono font-semibold text-gold-ink tabular-nums">
                      {minSilenceMs} ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={240}
                    max={1000}
                    step={40}
                    value={minSilenceMs}
                    onChange={(e) => setMinSilenceMs(Number(e.target.value))}
                    className="w-full accent-[#d9a441]"
                  />
                </div>
              </div>

              {silenceError ? (
                <p role="alert" className="text-xs font-medium text-rose-400">
                  {silenceError}
                </p>
              ) : null}

              <button
                type="button"
                disabled={isCleaningAudio || !silenceSourceBlob}
                onClick={handleRunSilenceRemover}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gold px-5 text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-50 cursor-pointer"
              >
                {isCleaningAudio ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-subtle-spin" aria-hidden="true" />
                    <span>အသံတိတ်နေရာ ဖြတ်ထုတ်နေပါသည်...</span>
                  </>
                ) : (
                  <>
                    <AudioLines className="h-4 w-4" aria-hidden="true" />
                    <span>အသံတိတ် ဖြတ်ထုတ်မယ်</span>
                  </>
                )}
              </button>

              {silenceOutput ? (
                <div className="rounded-xl border border-gold/50 bg-gold-tint p-4 space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded-lg bg-surface p-2">
                      <p className="text-ink-muted">မူရင်း</p>
                      <p className="font-mono font-bold text-ink tabular-nums">{silenceOutput.originalSec}s</p>
                    </div>
                    <div className="rounded-lg bg-surface p-2">
                      <p className="text-ink-muted">ဖြတ်ပြီး</p>
                      <p className="font-mono font-bold text-ink tabular-nums">{silenceOutput.trimmedSec}s</p>
                    </div>
                    <div className="rounded-lg bg-obsidian p-2 text-gold-bright">
                      <p className="text-stone-300">လျော့သွား</p>
                      <p className="font-mono font-bold tabular-nums">-{silenceOutput.removedSec}s</p>
                    </div>
                  </div>
                  <audio src={silenceOutput.url} controls className="w-full" />
                  <button
                    type="button"
                    onClick={() => {
                      const a = document.createElement('a');
                      a.href = silenceOutput.url;
                      a.download = 'mini-recap-cleaned.wav';
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                    }}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-obsidian text-xs font-bold text-gold-bright cursor-pointer"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>သန့်ရှင်းပြီး .wav အသံဖိုင် ဒေါင်းလုဒ်</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : activeTool === 'search' ? (
            <div className="space-y-3.5">
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSearchVideos();
                  }}
                  placeholder="ရှာဖွေလိုသော ခေါင်းစဉ် (ဥပမာ - Chinese drama recap)"
                  className="min-h-[44px] flex-1 rounded-xl border border-line-strong bg-canvas/50 px-3.5 text-sm text-ink focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30"
                />
                <button
                  type="button"
                  disabled={isSearching}
                  onClick={handleSearchVideos}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-gold px-5 text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {isSearching ? (
                    <Loader2 className="h-4 w-4 animate-subtle-spin" aria-hidden="true" />
                  ) : (
                    <Search className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>ရှာမယ်</span>
                </button>
              </div>

              <div className="flex gap-2">
                {(['all', 'youtube', 'bilibili'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setSearchPlatform(p)}
                    className={`min-h-[34px] rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                      searchPlatform === p
                        ? 'border-gold bg-obsidian text-gold-bright'
                        : 'border-line-strong bg-canvas text-ink'
                    }`}
                  >
                    {p === 'all' ? 'အားလုံး' : p === 'youtube' ? 'YouTube' : 'Bilibili'}
                  </button>
                ))}
              </div>

              {searchError ? (
                <p role="alert" className="text-xs font-medium text-rose-400">
                  {searchError}
                </p>
              ) : null}

              {searchSummary ? (
                <div className="rounded-xl bg-canvas p-3.5 text-sm leading-relaxed text-ink whitespace-pre-wrap">
                  {searchSummary}
                </div>
              ) : null}

              {previewHit && previewHit.embedUrl ? (
                <div className="overflow-hidden rounded-2xl border border-gold/50 bg-obsidian">
                  <div className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs text-stone-100">
                    <span className="truncate font-bold text-gold-bright">
                      Preview · {previewHit.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewHit(null)}
                      aria-label="Preview ပိတ်မယ်"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-white/10 cursor-pointer"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="aspect-video w-full bg-black">
                    <iframe
                      src={previewHit.embedUrl}
                      title={previewHit.title}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      referrerPolicy="no-referrer-when-downgrade"
                      className="h-full w-full border-0"
                    />
                  </div>
                </div>
              ) : null}

              {searchResults.length > 0 ? (
                <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                  {searchResults.map((hit) => {
                    const isPreviewing = previewHit?.url === hit.url;
                    return (
                      <div
                        key={hit.url}
                        className={`flex flex-col overflow-hidden rounded-2xl border transition-colors ${
                          isPreviewing
                            ? 'border-gold bg-gold-tint/50'
                            : 'border-line bg-canvas/50 hover:border-gold/60'
                        }`}
                      >
                        <div className="relative aspect-video w-full overflow-hidden bg-obsidian">
                          {hit.thumbnail ? (
                            <img
                              src={hit.thumbnail}
                              alt={hit.title}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-stone-400">
                              <Play className="h-7 w-7" aria-hidden="true" />
                            </div>
                          )}
                          <span className="absolute left-2 top-2 rounded-md bg-black/75 px-2 py-0.5 font-mono text-[10px] font-bold text-gold-bright uppercase">
                            {hit.platform === 'bilibili'
                              ? 'Bilibili'
                              : hit.platform === 'youtube'
                                ? 'YouTube'
                                : 'Web'}
                          </span>
                          {hit.duration ? (
                            <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                              {hit.duration}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-1 flex-col gap-2 p-3">
                          <a
                            href={hit.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="line-clamp-2 text-xs font-bold leading-snug text-ink hover:text-gold-ink sm:text-sm"
                          >
                            {hit.title}
                          </a>
                          {(hit.author || hit.views) ? (
                            <p className="truncate text-[11px] text-ink-muted">
                              {[hit.author, hit.views].filter(Boolean).join(' · ')}
                            </p>
                          ) : null}
                          <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
                            {hit.embedUrl ? (
                              <button
                                type="button"
                                onClick={() => setPreviewHit(isPreviewing ? null : hit)}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-obsidian px-2.5 text-[11px] font-bold text-gold-bright hover:bg-obsidian-soft cursor-pointer"
                              >
                                <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                                <span>{isPreviewing ? 'ပိတ်မယ်' : 'Preview'}</span>
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => handleCopy(`url-${hit.url}`, hit.url)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-line-strong bg-surface px-2.5 text-[11px] font-semibold text-ink cursor-pointer"
                            >
                              {copiedKey === `url-${hit.url}` ? (
                                <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3 w-3" aria-hidden="true" />
                              )}
                              <span>{copiedKey === `url-${hit.url}` ? 'ကူးပြီး' : 'Link'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCustomTopic(hit.title);
                                onSelectTool('custom');
                              }}
                              className="inline-flex min-h-[32px] items-center rounded-lg border border-gold/50 bg-gold-tint px-2.5 text-[11px] font-bold text-gold-ink cursor-pointer"
                            >
                              Script ရေး
                            </button>
                            <a
                              href={hit.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="အပြင်မှာ ဖွင့်ကြည့်မယ်"
                              className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-ink-secondary hover:text-ink"
                            >
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : activeTool === 'download' ? (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-ink-secondary">
                လက်ရှိ Recap မှ SRT၊ အရောင်ပါ ASS စာတန်းဖိုင်၊ TXT ဇာတ်ညွှန်း နှင့် သီဟ/နီလာ အသံဖိုင်များကို စက်ထဲသို့ တစ်ချက်နှိပ် သိမ်းနိုင်ပါသည်။
              </p>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <button
                  type="button"
                  disabled={!result}
                  onClick={() => {
                    if (!result) return;
                    const scaled = scaleCuesBySpeed(result.srtCues, speed);
                    triggerSrtDownload(buildSrtContent(scaled), result.title);
                  }}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-obsidian px-4 text-sm font-bold text-gold-bright hover:bg-obsidian-soft disabled:opacity-45 cursor-pointer"
                >
                  <Subtitles className="h-4 w-4" aria-hidden="true" />
                  <span>.srt ဒေါင်းလုဒ်</span>
                </button>

                <button
                  type="button"
                  disabled={!result}
                  onClick={() => {
                    if (!result) return;
                    const scaled = scaleCuesBySpeed(result.srtCues, speed);
                    triggerAssDownload(scaled, result.title, subtitleStyle);
                  }}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-gold bg-gold-tint px-4 text-sm font-bold text-gold-ink hover:bg-gold/20 disabled:opacity-45 cursor-pointer"
                >
                  <span
                    className="h-3 w-3 rounded-sm border border-black/20"
                    style={{ backgroundColor: subtitleStyle.textColor }}
                    aria-hidden="true"
                  />
                  <span>.ass (အရောင်ပါ)</span>
                </button>

                <button
                  type="button"
                  disabled={!result}
                  onClick={handleDownloadTxt}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-line-strong bg-canvas px-4 text-sm font-semibold text-ink hover:bg-surface-muted disabled:opacity-45 cursor-pointer"
                >
                  <FileText className="h-4 w-4 text-gold-ink" aria-hidden="true" />
                  <span>.txt ဇာတ်ညွှန်း</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (ttsAudioUrl) {
                      const ext = ttsAudioMime.includes('wav') ? 'wav' : 'mp3';
                      const a = document.createElement('a');
                      a.href = ttsAudioUrl;
                      a.download = `mini-recap-voice.${ext}`;
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                    } else {
                      if (result && !ttsText.trim()) {
                        onTtsTextChange(result.paragraphs.join('\n\n'));
                      }
                      onSelectTool('tts');
                    }
                  }}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-gold px-4 text-sm font-bold text-obsidian hover:bg-gold-bright cursor-pointer"
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  <span>{ttsAudioUrl ? 'အသံဖိုင် သိမ်းမယ်' : 'အသံထုတ်မယ်'}</span>
                </button>
              </div>
            </div>
          ) : activeTool === 'srt' ? (
            <div className="space-y-3.5">
              {/* Sub-mode tabs: Translate vs Timeline Editor */}
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-canvas p-1 border border-line">
                <button
                  type="button"
                  onClick={() => setSrtTab('translate')}
                  className={`min-h-[36px] rounded-lg text-xs font-bold cursor-pointer ${
                    srtTab === 'translate'
                      ? 'bg-obsidian text-gold-bright'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  ဘာသာပြန်မယ် (၄ နာရီအထိ)
                </button>
                <button
                  type="button"
                  onClick={() => setSrtTab('editor')}
                  className={`min-h-[36px] rounded-lg text-xs font-bold cursor-pointer ${
                    srtTab === 'editor'
                      ? 'bg-obsidian text-gold-bright'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  Timeline Editor ({translatedCues.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={srtFileInputRef}
                  type="file"
                  accept=".srt,text/plain"
                  onChange={handleSrtFileUpload}
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => srtFileInputRef.current?.click()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-line-strong bg-canvas px-3 text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                  <span>.srt ဖိုင်တင်မယ်</span>
                </button>
                {result ? (
                  <button
                    type="button"
                    onClick={handleLoadCurrentSrtIntoEditor}
                    className="inline-flex min-h-[38px] items-center rounded-lg border border-line-strong bg-canvas px-3 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
                  >
                    လက်ရှိ Recap SRT ဖွင့်မယ်
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => setShowSrtStylePanel((v) => !v)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                    showSrtStylePanel
                      ? 'border-gold bg-obsidian text-gold-bright'
                      : 'border-line-strong bg-canvas text-ink hover:bg-surface-muted'
                  }`}
                >
                  <Palette className="h-3.5 w-3.5 text-gold-ink" aria-hidden="true" />
                  <span>စာလုံးအရောင်</span>
                </button>
              </div>

              {showSrtStylePanel ? (
                <SubtitleStylePanel
                  style={subtitleStyle}
                  onChange={onSubtitleStyleChange}
                  sampleText={translatedCues[0]?.text || 'မြန်မာ စာတန်းထိုး နမူနာ စာသားပါ'}
                  onClose={() => setShowSrtStylePanel(false)}
                  variant="dark"
                />
              ) : null}

              {srtTab === 'translate' ? (
                <>
                  {/* Dual Subtitles toggle */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSrtDualMode(false)}
                      className={`min-h-[38px] rounded-lg border text-xs font-semibold cursor-pointer ${
                        !srtDualMode
                          ? 'border-gold bg-gold-tint text-gold-ink'
                          : 'border-line-strong bg-canvas text-ink-secondary'
                      }`}
                    >
                      မြန်မာ တစ်ဘာသာ
                    </button>
                    <button
                      type="button"
                      onClick={() => setSrtDualMode(true)}
                      className={`min-h-[38px] rounded-lg border text-xs font-semibold cursor-pointer ${
                        srtDualMode
                          ? 'border-gold bg-obsidian text-gold-bright'
                          : 'border-line-strong bg-canvas text-ink-secondary'
                      }`}
                    >
                      နှစ်ဘာသာ (Dual: မူရင်း + မြန်မာ)
                    </button>
                  </div>

                  <textarea
                    rows={5}
                    value={srtInput}
                    onChange={(e) => setSrtInput(e.target.value)}
                    placeholder={'1\n00:00:00,000 --> 00:00:04,000\nWelcome back to the channel!'}
                    className="w-full rounded-xl border border-line-strong bg-canvas/50 px-3.5 py-2.5 font-mono text-xs leading-relaxed text-ink focus:border-gold focus:bg-surface focus:outline-none focus:ring-2 focus:ring-gold/30"
                  />

                  {srtError ? (
                    <p role="alert" className="text-xs font-medium text-rose-400">
                      {srtError}
                    </p>
                  ) : null}

                  <button
                    type="button"
                    disabled={isTranslatingSrt || !srtInput.trim()}
                    onClick={handleTranslateSrt}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gold px-5 text-sm font-bold text-obsidian hover:bg-gold-bright disabled:opacity-50 cursor-pointer"
                  >
                    {isTranslatingSrt ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-subtle-spin" aria-hidden="true" />
                        <span>အပိုင်းလိုက် မြန်မာလို ဘာသာပြန်နေပါသည်...</span>
                      </>
                    ) : (
                      <span>
                        {srtDualMode
                          ? 'နှစ်ဘာသာ (Dual) စာတန်းထိုး ထုတ်မယ်'
                          : 'မြန်မာလို ဘာသာပြန်မယ် (၄ နာရီအထိ)'}
                      </span>
                    )}
                  </button>
                </>
              ) : (
                <div className="space-y-3">
                  {/* Live Styled Preview Bar (supports Dual top line!) */}
                  <div className="flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl bg-gradient-to-br from-[#1f1c18] via-[#12110f] to-[#2b2418] px-4 py-3 text-center">
                    {translatedCues[0]?.originalText ? (
                      <span className="text-xs font-medium text-white/90">
                        {translatedCues[0].originalText}
                      </span>
                    ) : null}
                    <span
                      className={`myanmar-prose inline-block max-w-full rounded-lg px-3 py-1 ${subtitleBgClass(subtitleStyle.bgMode)}`}
                      style={{
                        color: subtitleStyle.textColor,
                        fontSize: `${Math.max(14, Math.min(26, subtitleStyle.fontSize))}px`,
                        fontWeight: subtitleStyle.bold ? 700 : 400,
                        textShadow: subtitleTextShadow(subtitleStyle),
                        lineHeight: 1.5,
                      }}
                    >
                      {translatedCues[0]?.text || 'မြန်မာ စာတန်းထိုး နမူနာ'}
                    </span>
                  </div>

                  {srtTruncated ? (
                    <div className="flex items-start gap-2 rounded-xl border border-gold/40 bg-gold-tint px-3 py-2 text-xs text-ink">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink" aria-hidden="true" />
                      <span className="tabular-nums">
                        စာတန်းလိုင်း {srtTotalCount} လိုင်း ရှိသည့်အနက် ၄ နာရီစာ အများဆုံး {translatedCues.length} လိုင်းကို ဘာသာပြန်ပေးထားပါသည်။
                      </span>
                    </div>
                  ) : null}

                  {/* Global Shift & Add Cue Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas p-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-ink-secondary mr-1">အားလုံးရွှေ့:</span>
                      {[-1, -0.5, 0.5, 1].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          disabled={translatedCues.length === 0}
                          onClick={() => setTranslatedCues((prev) => shiftCues(prev, delta))}
                          className="rounded-md border border-line-strong bg-surface px-2 py-1 font-mono font-semibold text-ink hover:border-gold disabled:opacity-40 cursor-pointer"
                        >
                          {delta > 0 ? `+${delta}s` : `${delta}s`}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleAddCue}
                      className="inline-flex items-center gap-1 rounded-md bg-obsidian px-2.5 py-1 font-bold text-gold-bright cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>စာတန်းထပ်ထည့်</span>
                    </button>
                  </div>

                  {/* Download Row */}
                  {translatedCues.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const scaled = scaleCuesBySpeed(translatedCues, speed);
                          if (hasDualData) {
                            triggerDualSrtDownload(scaled, 'mini-recap');
                          } else {
                            triggerSrtDownload(buildSrtContent(scaled), 'translated-burmese');
                          }
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-obsidian px-3.5 text-xs font-bold text-gold-bright hover:bg-obsidian-soft cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{hasDualData ? 'Dual .srt' : '.srt ဒေါင်းလုဒ်'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const scaled = scaleCuesBySpeed(translatedCues, speed);
                          if (hasDualData) {
                            triggerDualAssDownload(scaled, 'mini-recap', subtitleStyle);
                          } else {
                            triggerAssDownload(scaled, 'translated-burmese', subtitleStyle);
                          }
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-gold bg-gold-tint px-3.5 text-xs font-bold text-gold-ink hover:bg-gold/20 cursor-pointer"
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-sm border border-black/20"
                          style={{ backgroundColor: subtitleStyle.textColor }}
                          aria-hidden="true"
                        />
                        <span>{hasDualData ? 'Dual .ass (အရောင်ပါ)' : '.ass ဒေါင်းလုဒ်'}</span>
                      </button>
                    </div>
                  ) : null}

                  {/* Cue Timeline Editor Rows */}
                  {translatedCues.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-line-strong bg-canvas/50 p-6 text-center text-xs text-ink-muted">
                      SRT ဘာသာပြန်ပြီးမှ သို့မဟုတ် “လက်ရှိ Recap SRT ဖွင့်မယ်” / “စာတန်းထပ်ထည့်” ကို နှိပ်ပြီး အချိန်ညှိနိုင်ပါသည်။
                    </div>
                  ) : (
                    <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                      {translatedCues.map((cue, idx) => (
                        <div key={`${cue.index}-${idx}`} className="rounded-lg border border-line bg-canvas/50 p-2.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-semibold text-gold-ink tabular-nums">
                              #{idx + 1} · {formatSrtTime(cue.startSec)} → {formatSrtTime(cue.endSec)}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleNudgeCueTime(idx, 'startSec', -0.5)}
                                className="rounded border border-line-strong bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink cursor-pointer"
                                title="Start -0.5s"
                              >
                                S-
                              </button>
                              <button
                                type="button"
                                onClick={() => handleNudgeCueTime(idx, 'startSec', 0.5)}
                                className="rounded border border-line-strong bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink cursor-pointer"
                                title="Start +0.5s"
                              >
                                S+
                              </button>
                              <button
                                type="button"
                                onClick={() => handleNudgeCueTime(idx, 'endSec', -0.5)}
                                className="rounded border border-line-strong bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink cursor-pointer"
                                title="End -0.5s"
                              >
                                E-
                              </button>
                              <button
                                type="button"
                                onClick={() => handleNudgeCueTime(idx, 'endSec', 0.5)}
                                className="rounded border border-line-strong bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink cursor-pointer"
                                title="End +0.5s"
                              >
                                E+
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCue(idx)}
                                aria-label="စာတန်းဖျက်မယ်"
                                className="ml-1 inline-flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                          {hasDualData || srtDualMode ? (
                            <input
                              type="text"
                              value={cue.originalText || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setTranslatedCues((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, originalText: val } : item))
                                );
                              }}
                              placeholder="မူရင်းဘာသာ စာကြောင်း"
                              className="w-full rounded-md border border-line bg-surface/80 px-2.5 py-1 text-xs text-ink-secondary focus:border-gold focus:outline-none"
                            />
                          ) : null}
                          <input
                            type="text"
                            value={cue.text}
                            onChange={(e) => {
                              const val = e.target.value;
                              setTranslatedCues((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, text: val } : item))
                              );
                            }}
                            placeholder="မြန်မာ စာတန်းထိုး စာကြောင်း"
                            className="w-full rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-sm text-ink focus:border-gold focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : activeTool === 'tts' ? (
            <VoiceStudioPanel
              text={ttsText}
              onTextChange={onTtsTextChange}
              audioUrl={ttsAudioUrl}
              audioMime={ttsAudioMime}
              onAudioGenerated={onTtsAudioGenerated}
            />
          ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
