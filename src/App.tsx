import { useEffect, useRef, useState } from 'react';
import { Home, Scissors, Sparkles, Wrench } from 'lucide-react';
import studioHeroImg from './assets/images/studio_hero_cinema_1798204922137.jpg';
import studioShowcaseImg from './assets/images/studio_recap_showcase_1798204922893.jpg';
import { Header } from './components/Header';
import { UploadSection } from './components/UploadSection';
import type { InputMode } from './components/UploadSection';
import { LongVideoSplitDrawer } from './components/LongVideoSplitDrawer';
import type { SplitWorkspaceView } from './components/LongVideoSplitDrawer';
import { RecapStudioDrawer } from './components/RecapStudioDrawer';
import type { RecapToRecapRunOptions } from './components/RecapToRecapWizard';
import { ProcessingSection } from './components/ProcessingSection';
import { ResultSection } from './components/ResultSection';
import { HistorySection } from './components/HistorySection';
import { ToolsSection } from './components/ToolsSection';
import type { ActiveToolId } from './components/ToolsSection';
import { ApiSettingsModal } from './components/ApiSettingsModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  buildSplitParts,
  MAX_TOTAL_DURATION_SEC,
  MAX_VIDEO_DURATION_SEC,
  prepareMediaPayload,
  readMediaDuration,
} from './lib/audio';
import {
  clearAllHistory,
  loadRecentHistory,
  removeHistoryItem,
  saveRecapToHistory,
} from './lib/history';
import {
  loadSavedProjects,
  removeSavedProject,
  upsertSavedProject,
} from './lib/savedProjects';
import {
  buildCuesFromParts,
  buildSrtContent,
  formatDisplayDuration,
} from './lib/srt';
import {
  downloadVideoFromLink,
  extractUrlFromShareText,
} from './lib/linkDownloader';
import type { LinkDownloadProgress } from './lib/linkDownloader';
import {
  loadActiveCharacterNotes,
  saveActiveCharacterNotes,
} from './lib/glossary';
import {
  DEFAULT_BGM_CONFIG,
  DEFAULT_CANVAS_SETTINGS,
  DEFAULT_SUBTITLE_STYLE,
  DEFAULT_WATERMARK_CONFIG,
} from './types/recap';
import type {
  BgmConfig,
  CanvasSettings,
  ProgressStage,
  RecapHistoryItem,
  RecapResult,
  RecapStreamEvent,
  RecapStylePreset,
  SavedLongVideoProject,
  ServerCapabilities,
  SubtitleStyleConfig,
  TranscriptionEngine,
  VideoPart,
  WatermarkConfig,
} from './types/recap';

const SUBTITLE_STYLE_STORAGE_KEY = 'mini-recap-subtitle-style-v1';
const WATERMARK_STORAGE_KEY = 'mini-recap-watermark-v1';

function loadWatermarkConfig(): WatermarkConfig {
  try {
    const raw = window.localStorage.getItem(WATERMARK_STORAGE_KEY);
    if (!raw) return DEFAULT_WATERMARK_CONFIG;
    const parsed = JSON.parse(raw) as Partial<WatermarkConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      text: typeof parsed.text === 'string' ? parsed.text.slice(0, 60) : DEFAULT_WATERMARK_CONFIG.text,
      position:
        parsed.position === 'top-left' ||
        parsed.position === 'top-right' ||
        parsed.position === 'bottom-left' ||
        parsed.position === 'bottom-right'
          ? parsed.position
          : DEFAULT_WATERMARK_CONFIG.position,
      opacity:
        typeof parsed.opacity === 'number' && parsed.opacity >= 20 && parsed.opacity <= 100
          ? parsed.opacity
          : DEFAULT_WATERMARK_CONFIG.opacity,
      motionMode:
        parsed.motionMode === 'bounce-corners' || parsed.motionMode === 'wander'
          ? parsed.motionMode
          : 'static',
      circular: typeof parsed.circular === 'boolean' ? parsed.circular : true,
    };
  } catch {
    return DEFAULT_WATERMARK_CONFIG;
  }
}

function loadSubtitleStyle(): SubtitleStyleConfig {
  try {
    const raw = window.localStorage.getItem(SUBTITLE_STYLE_STORAGE_KEY);
    if (!raw) return DEFAULT_SUBTITLE_STYLE;
    const parsed = JSON.parse(raw) as Partial<SubtitleStyleConfig>;
    return {
      textColor:
        typeof parsed.textColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.textColor)
          ? parsed.textColor
          : DEFAULT_SUBTITLE_STYLE.textColor,
      outlineColor:
        typeof parsed.outlineColor === 'string' &&
        (parsed.outlineColor === 'none' || /^#[0-9a-fA-F]{6}$/.test(parsed.outlineColor))
          ? parsed.outlineColor
          : DEFAULT_SUBTITLE_STYLE.outlineColor,
      outlineWidth:
        typeof parsed.outlineWidth === 'number' && parsed.outlineWidth >= 0 && parsed.outlineWidth <= 4
          ? parsed.outlineWidth
          : DEFAULT_SUBTITLE_STYLE.outlineWidth,
      bgMode:
        parsed.bgMode === 'none' ||
        parsed.bgMode === 'semi' ||
        parsed.bgMode === 'solid' ||
        parsed.bgMode === 'gold'
          ? parsed.bgMode
          : DEFAULT_SUBTITLE_STYLE.bgMode,
      fontSize:
        typeof parsed.fontSize === 'number' && parsed.fontSize >= 14 && parsed.fontSize <= 36
          ? parsed.fontSize
          : DEFAULT_SUBTITLE_STYLE.fontSize,
      bold:
        typeof parsed.bold === 'boolean' ? parsed.bold : DEFAULT_SUBTITLE_STYLE.bold,
      visible:
        typeof parsed.visible === 'boolean' ? parsed.visible : DEFAULT_SUBTITLE_STYLE.visible,
      position:
        parsed.position === 'top' ||
        parsed.position === 'middle' ||
        parsed.position === 'bottom' ||
        parsed.position === 'custom'
          ? parsed.position
          : DEFAULT_SUBTITLE_STYLE.position,
      fontFamily:
        parsed.fontFamily === 'classic' ||
        parsed.fontFamily === 'rounded' ||
        parsed.fontFamily === 'cinema'
          ? parsed.fontFamily
          : DEFAULT_SUBTITLE_STYLE.fontFamily,
      karaoke:
        typeof parsed.karaoke === 'boolean' ? parsed.karaoke : DEFAULT_SUBTITLE_STYLE.karaoke,
      karaokeColor:
        typeof parsed.karaokeColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.karaokeColor)
          ? parsed.karaokeColor
          : DEFAULT_SUBTITLE_STYLE.karaokeColor,
      karaokePop:
        typeof parsed.karaokePop === 'boolean'
          ? parsed.karaokePop
          : DEFAULT_SUBTITLE_STYLE.karaokePop,
      customYPercent:
        typeof parsed.customYPercent === 'number' && parsed.customYPercent >= 10 && parsed.customYPercent <= 95
          ? parsed.customYPercent
          : DEFAULT_SUBTITLE_STYLE.customYPercent,
      maxWordsPerCue:
        typeof parsed.maxWordsPerCue === 'number' && parsed.maxWordsPerCue >= 3 && parsed.maxWordsPerCue <= 14
          ? parsed.maxWordsPerCue
          : DEFAULT_SUBTITLE_STYLE.maxWordsPerCue,
      widthPercent:
        typeof parsed.widthPercent === 'number' && parsed.widthPercent >= 50 && parsed.widthPercent <= 100
          ? parsed.widthPercent
          : DEFAULT_SUBTITLE_STYLE.widthPercent,
    };
  } catch {
    return DEFAULT_SUBTITLE_STYLE;
  }
}

function validateClientUrl(raw: string): string | null {
  const extracted = extractUrlFromShareText(raw);
  if (!extracted) {
    return 'ဗီဒီယိုလင့်ခ် မတွေ့ပါ။ https:// ဖြင့်စသော RedNote / Facebook / TikTok / YouTube / MP4 လင့်ခ်ကို ထည့်ပေးပါ။';
  }
  let parsed: URL;
  try {
    parsed = new URL(extracted);
  } catch {
    return 'လင့်ခ်ပုံစံ မမှန်ကန်ပါ။ https:// ဖြင့်စသော ဗီဒီယိုလင့်ခ်အပြည့်အစုံ ထည့်ပေးပါ။';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'http သို့မဟုတ် https လင့်ခ်များကိုသာ အသုံးပြုနိုင်ပါသည်။';
  }
  return null;
}

export default function App() {
  const [mode, setMode] = useState<InputMode>('file');
  const [engine, setEngine] = useState<TranscriptionEngine>('gemini');
  const [manualAiEnabled, setManualAiEnabled] = useState<boolean>(false);
  const [capabilities, setCapabilities] = useState<ServerCapabilities>({
    geminiReady: true,
    assemblyAiReady: false,
    ffmpegReady: false,
    ytDlpReady: false,
  });

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileDurationSec, setFileDurationSec] = useState<number>(0);
  const [isCheckingDuration, setIsCheckingDuration] = useState<boolean>(false);
  const [videoUrl, setVideoUrl] = useState<string>('');
  const [manualText, setManualText] = useState<string>('');
  const [manualDurationSec, setManualDurationSec] = useState<string>('');

  // Split / PeakCut / Canvas / Speed / Subtitle Style / Manual AI Part-by-Part state
  const [splitDrawerOpen, setSplitDrawerOpen] = useState<boolean>(false);
  const [splitDrawerView, setSplitDrawerView] = useState<SplitWorkspaceView>('entry');
  const [recapStudioOpen, setRecapStudioOpen] = useState<boolean>(false);
  const [recapStudioTarget, setRecapStudioTarget] = useState<{
    title?: string;
    startSec?: number;
    endSec?: number;
    partId?: string;
  }>({});
  const [videoTitle, setVideoTitle] = useState<string>('');
  const [savedProjects, setSavedProjects] = useState<SavedLongVideoProject[]>([]);
  const [parts, setParts] = useState<VideoPart[]>([]);
  const [activeChunkMinutes, setActiveChunkMinutes] = useState<number | null>(null);
  const [canvas, setCanvas] = useState<CanvasSettings>(DEFAULT_CANVAS_SETTINGS);
  const [speed, setSpeed] = useState<number>(1.0);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyleConfig>(() =>
    typeof window !== 'undefined' ? loadSubtitleStyle() : DEFAULT_SUBTITLE_STYLE
  );
  const [stylePreset, setStylePreset] = useState<RecapStylePreset>('conversational');
  const [characterNotes, setCharacterNotes] = useState<string>(() =>
    typeof window !== 'undefined' ? loadActiveCharacterNotes() : ''
  );
  const handleCharacterNotesChange = (val: string) => {
    setCharacterNotes(val);
    saveActiveCharacterNotes(val);
  };
  const [watermark, setWatermark] = useState<WatermarkConfig>(() =>
    typeof window !== 'undefined' ? loadWatermarkConfig() : DEFAULT_WATERMARK_CONFIG
  );
  const [watermarkLogoUrl, setWatermarkLogoUrl] = useState<string | null>(null);
  const watermarkLogoUrlRef = useRef<string | null>(null);
  const [bgm, setBgm] = useState<BgmConfig>(DEFAULT_BGM_CONFIG);
  const [bgmFile, setBgmFile] = useState<File | null>(null);
  const [isBatchRunning, setIsBatchRunning] = useState<boolean>(false);
  const [batchStatusText, setBatchStatusText] = useState<string>('');
  const batchStopRef = useRef<boolean>(false);
  const partDubUrlsRef = useRef<string[]>([]);

  const [status, setStatus] = useState<'idle' | 'processing' | 'done' | 'error'>('idle');
  const [stage, setStage] = useState<ProgressStage>('preparing');
  const [percent, setPercent] = useState<number>(0);
  const [progressMessage, setProgressMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [result, setResult] = useState<RecapResult | null>(null);
  const [historyItems, setHistoryItems] = useState<RecapHistoryItem[]>([]);

  // Tools Studio + Edge TTS voice state
  const [activeTool, setActiveTool] = useState<ActiveToolId>('none');
  const [apiGuideOpen, setApiGuideOpen] = useState<boolean>(false);
  const [ttsText, setTtsText] = useState<string>('');
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string>('');
  const [ttsAudioMime, setTtsAudioMime] = useState<string>('audio/mpeg');
  const [ttsAudioBlob, setTtsAudioBlob] = useState<Blob | null>(null);
  const ttsUrlRef = useRef<string>('');

  const abortRef = useRef<AbortController | null>(null);

  const openSplitTool = (targetView?: SplitWorkspaceView) => {
    setSplitDrawerView(targetView ?? (selectedFile ? 'parts' : 'entry'));
    setSplitDrawerOpen(true);
  };

  const openRecapStudio = (target?: {
    title?: string;
    startSec?: number;
    endSec?: number;
    partId?: string;
  }) => {
    setRecapStudioTarget(target || {});
    setRecapStudioOpen(true);
  };

  const handleSubtitleStyleChange = (next: SubtitleStyleConfig) => {
    setSubtitleStyle(next);
    try {
      window.localStorage.setItem(SUBTITLE_STYLE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleWatermarkChange = (next: WatermarkConfig) => {
    setWatermark(next);
    try {
      window.localStorage.setItem(WATERMARK_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleWatermarkLogoSelect = (file: File | null) => {
    if (watermarkLogoUrlRef.current) {
      URL.revokeObjectURL(watermarkLogoUrlRef.current);
      watermarkLogoUrlRef.current = null;
    }
    if (!file) {
      setWatermarkLogoUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    watermarkLogoUrlRef.current = url;
    setWatermarkLogoUrl(url);
  };

  useEffect(() => {
    return () => {
      if (ttsUrlRef.current) {
        URL.revokeObjectURL(ttsUrlRef.current);
      }
      if (watermarkLogoUrlRef.current) {
        URL.revokeObjectURL(watermarkLogoUrlRef.current);
      }
      partDubUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const refreshCapabilities = async (): Promise<ServerCapabilities> => {
    const res = await fetch('/api/config');
    if (!res.ok) throw new Error('CONFIG_FETCH_FAILED');
    const data = (await res.json()) as Partial<ServerCapabilities>;
    const next: ServerCapabilities = {
      geminiReady: Boolean(data.geminiReady),
      assemblyAiReady: Boolean(data.assemblyAiReady),
      ffmpegReady: Boolean(data.ffmpegReady),
      ytDlpReady: Boolean(data.ytDlpReady),
    };
    setCapabilities(next);
    return next;
  };

  useEffect(() => {
    setHistoryItems(loadRecentHistory());
    setSavedProjects(loadSavedProjects());
    refreshCapabilities().catch(() => undefined);
  }, []);

  // Auto-save long video metadata to localStorage whenever file/parts change
  useEffect(() => {
    if (!selectedFile || fileDurationSec <= 0) return;
    const completedCount = parts.filter((p) => (p.pastedScript || '').trim().length > 0).length;
    setSavedProjects(
      upsertSavedProject({
        id: `proj-${selectedFile.name}`,
        title: videoTitle.trim() || selectedFile.name,
        fileName: selectedFile.name,
        durationSec: fileDurationSec,
        chunkMinutes: activeChunkMinutes,
        partsCount: parts.length,
        completedCount,
        updatedAt: Date.now(),
      })
    );
  }, [selectedFile, fileDurationSec, videoTitle, activeChunkMinutes, parts]);

  const scrollTo = (id: string) => {
    window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 80);
  };

  const handleModeChange = (nextMode: InputMode) => {
    setMode(nextMode);
    setErrorMessage('');
  };

  const handleEngineChange = (nextEngine: TranscriptionEngine) => {
    setEngine(nextEngine);
    setErrorMessage('');
  };

  const handleManualAiToggle = (enabled: boolean) => {
    setManualAiEnabled(enabled);
    if (enabled) {
      if (parts.length === 0 && fileDurationSec > 0) {
        const defaultChunk = fileDurationSec > MAX_VIDEO_DURATION_SEC ? 2 : Math.max(1, Math.ceil(fileDurationSec / 60));
        setActiveChunkMinutes(fileDurationSec > MAX_VIDEO_DURATION_SEC ? 2 : null);
        setParts(buildSplitParts(fileDurationSec, defaultChunk));
      } else if (parts.length === 0) {
        setParts([
          {
            id: 'manual-part-1',
            index: 1,
            label: 'အပိုင်း 1',
            startSec: 0,
            endSec: 180,
            kind: 'split',
          },
        ]);
      }
      openSplitTool('manual');
    }
  };

  const handleFileSelect = async (file: File) => {
    setErrorMessage('');
    setResult(null);
    setParts([]);
    setActiveChunkMinutes(null);
    setVideoTitle(file.name.replace(/\.[^.]+$/, ''));
    if (status !== 'processing') {
      setStatus('idle');
      setPercent(0);
    }

    const lowerName = file.name.toLowerCase();
    const hasMediaExt = /\.(mp4|mov|webm|m4v|mkv|avi|3gp|mp3|wav|m4a|ogg|aac|flac)$/.test(lowerName);
    if (!file.type.startsWith('video/') && !file.type.startsWith('audio/') && !hasMediaExt) {
      setSelectedFile(null);
      setFileDurationSec(0);
      setErrorMessage('ဗီဒီယို သို့မဟုတ် အသံဖိုင် (MP4, MOV, WebM, MP3) များကိုသာ ရွေးချယ်ပေးပါ။');
      return;
    }

    setSelectedFile(file);
    setFileDurationSec(0);
    setIsCheckingDuration(true);

    try {
      const duration = await readMediaDuration(file);
      setFileDurationSec(duration);
      if (duration > MAX_VIDEO_DURATION_SEC + 0.5) {
        const autoParts = buildSplitParts(duration, 2);
        setActiveChunkMinutes(2);
        setParts(autoParts);
      } else {
        setActiveChunkMinutes(null);
        setParts([
          {
            id: 'full-1',
            index: 1,
            label: 'အပိုင်း 1 (အပြည့်)',
            startSec: 0,
            endSec: Number(duration.toFixed(1)),
            kind: 'split',
          },
        ]);
      }
    } catch {
      setFileDurationSec(0);
    } finally {
      setIsCheckingDuration(false);
    }
  };

  const handleClearFile = () => {
    setSelectedFile(null);
    setFileDurationSec(0);
    setParts([]);
    setActiveChunkMinutes(null);
    setErrorMessage('');
    if (status !== 'processing') {
      setStatus('idle');
      setPercent(0);
    }
  };

  const handleCancel = () => {
    batchStopRef.current = true;
    setIsBatchRunning(false);
    setBatchStatusText('');
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus('idle');
    setPercent(0);
    setProgressMessage('');
    setErrorMessage('လုပ်ဆောင်မှုကို ပယ်ဖျက်လိုက်ပါပြီ။');
  };

  const handleStopBatch = () => {
    batchStopRef.current = true;
    setBatchStatusText('ရပ်တန့်နေပါသည်... ပြီးစီးထားသော အပိုင်းများကို သိမ်းဆည်းပေးပါမည်။');
    abortRef.current?.abort();
  };

  const handleReset = () => {
    batchStopRef.current = true;
    setIsBatchRunning(false);
    setBatchStatusText('');
    abortRef.current?.abort();
    abortRef.current = null;
    setSelectedFile(null);
    setFileDurationSec(0);
    setVideoUrl('');
    setManualText('');
    setManualDurationSec('');
    setParts([]);
    setActiveChunkMinutes(null);
    setManualAiEnabled(false);
    setCanvas(DEFAULT_CANVAS_SETTINGS);
    setSpeed(1.0);
    setResult(null);
    setStatus('idle');
    setStage('preparing');
    setPercent(0);
    setProgressMessage('');
    setErrorMessage('');
    scrollTo('upload');
  };

  const handleOpenHistory = (item: RecapHistoryItem) => {
    setResult(item.result);
    setStatus('done');
    setStage('done');
    setPercent(100);
    setErrorMessage('');
    scrollTo('result');
  };

  const handleDeleteHistory = (id: string) => {
    setHistoryItems(removeHistoryItem(id));
  };

  const handleClearAllHistory = () => {
    clearAllHistory();
    setHistoryItems([]);
  };

  const runRecapStream = async (
    requestBody: Record<string, unknown>,
    onComplete?: (recap: RecapResult) => void
  ) => {
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch('/api/recap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error('ဆာဗာသို့ ချိတ်ဆက်ရာတွင် အမှားဖြစ်သွားပါသည်။ ပြန်လည်ကြိုးစားပေးပါ။');
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('တုံ့ပြန်ချက်ကို ဖတ်၍မရပါ။ ပြန်လည်ကြိုးစားပေးပါ။');
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let receivedTerminal = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          let event: RecapStreamEvent;
          try {
            event = JSON.parse(trimmed) as RecapStreamEvent;
          } catch {
            continue;
          }

          if (event.type === 'progress') {
            setStage(event.stage);
            setPercent((prev) => Math.max(prev, event.percent));
            setProgressMessage(event.message);
          } else if (event.type === 'result') {
            receivedTerminal = true;
            setResult(event.data);
            setHistoryItems(saveRecapToHistory(event.data));
            setStage('done');
            setPercent(100);
            setStatus('done');
            setProgressMessage('');
            onComplete?.(event.data);
            scrollTo('result');
          } else if (event.type === 'error') {
            receivedTerminal = true;
            setStatus('error');
            setErrorMessage(event.message);
          }
        }
      }

      if (!receivedTerminal && !controller.signal.aborted) {
        setStatus('error');
        setErrorMessage('လုပ်ဆောင်မှု မပြီးဆုံးခင် ပြတ်တောက်သွားပါသည်။ ပြန်လည်ကြိုးစားပေးပါ။');
      }
    } catch (err) {
      if (controller.signal.aborted) return;

      const raw = err instanceof Error ? err.message : '';
      let friendly = 'လုပ်ဆောင်မှု မအောင်မြင်ပါ။ ခဏနေမှ ပြန်လည်ကြိုးစားပေးပါ။';

      if (raw === 'VIDEO_TOO_LONG') {
        friendly = 'ဤအပိုင်းသည် တစ်ခါတည်းပို့ရန် ၃ မိနစ်ထက် ရှည်နေပါသည်။ အလိုအလျောက် အပိုင်းခွဲခြင်း သို့မဟုတ် အပိုင်းခွဲ Tool ကို အသုံးပြုပေးပါ။';
      } else if (raw === 'NO_AUDIO_TRACK') {
        friendly = 'ဤအပိုင်းထဲတွင် အသံမပါဝင်ပါ သို့မဟုတ် အသံအလွန်တိုးနေပါသည်။ အသံရှင်းလင်းသော အပိုင်းကို ရွေးပေးပါ။';
      } else if (raw === 'SEGMENT_EXTRACT_FAILED') {
        friendly = 'ဤဗီဒီယိုအပိုင်း၏ အသံကို စက်ထဲမှ ခွဲထုတ်၍ မရပါ။ MP4 ဖိုင်ဖြင့် ပြန်စမ်းပေးပါ။';
      } else if (raw === 'AUDIO_EXTRACT_TOO_LARGE') {
        friendly = 'ဗီဒီယိုဖိုင် အရွယ်အစား ကြီးလွန်းပြီး အသံခွဲထုတ်၍မရပါ။ ၁၈ MB အောက် MP4 ဖိုင်ဖြင့် ပြန်စမ်းပေးပါ။';
      } else if (raw) {
        friendly = raw;
      }

      setStatus('error');
      setErrorMessage(friendly);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const fetchRecapOnce = async (
    requestBody: Record<string, unknown>,
    signal: AbortSignal,
    onProgress?: (event: RecapStreamEvent & { type: 'progress' }) => void
  ): Promise<RecapResult> => {
    const response = await fetch('/api/recap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
      signal,
    });
    if (!response.ok) {
      throw new Error('ဆာဗာသို့ ချိတ်ဆက်ရာတွင် အမှားဖြစ်သွားပါသည်။');
    }
    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error('တုံ့ပြန်ချက်ကို ဖတ်၍မရပါ။');
    }
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let event: RecapStreamEvent;
        try {
          event = JSON.parse(trimmed) as RecapStreamEvent;
        } catch {
          continue;
        }
        if (event.type === 'progress') {
          onProgress?.(event);
        } else if (event.type === 'result') {
          return event.data;
        } else if (event.type === 'error') {
          throw new Error(event.message);
        }
      }
    }
    throw new Error('လုပ်ဆောင်မှု မပြီးဆုံးခင် ပြတ်တောက်သွားပါသည်။');
  };

  /**
   * Processes any video part (even 10/15/20/30 min chunks from a 4-hour movie)
   * by sub-slicing internally into <= 180s audio segments on-device.
   */
  const recapPartWithSubSlicing = async (
    file: File,
    part: VideoPart,
    signal: AbortSignal,
    onSubStatus?: (msg: string, ratio: number) => void,
    targetLang: 'my' | 'en' | 'th' | 'zh' = 'my',
    overrideStyle?: RecapStylePreset,
    overrideGlossary?: string
  ): Promise<RecapResult> => {
    const MAX_SLICE = MAX_VIDEO_DURATION_SEC; // 180s safe slice
    const windows: Array<{ startSec: number; endSec: number }> = [];
    let cursor = part.startSec;
    while (cursor < part.endSec - 0.5) {
      const nextEnd = Math.min(part.endSec, cursor + MAX_SLICE);
      windows.push({
        startSec: Number(cursor.toFixed(1)),
        endSec: Number(nextEnd.toFixed(1)),
      });
      cursor = nextEnd;
    }
    if (windows.length === 0) {
      throw new Error('SEGMENT_EXTRACT_FAILED');
    }

    const paragraphs: string[] = [];
    const transcripts: string[] = [];
    let detectedLanguage = '';
    let title = `${file.name.replace(/\.[^.]+$/, '').slice(0, 32)} · ${part.label}`;
    let engineUsed: RecapResult['engineUsed'] = engine;

    for (let i = 0; i < windows.length; i++) {
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const win = windows[i];
      const subLabel =
        windows.length > 1
          ? `${part.label} (${i + 1}/${windows.length})`
          : part.label;

      onSubStatus?.(`${subLabel} အသံခွဲထုတ်နေပါသည်...`, i / windows.length);

      const payload = await prepareMediaPayload(file, win.endSec - win.startSec, {
        startSec: win.startSec,
        endSec: win.endSec,
      });

      onSubStatus?.(
        engine === 'assemblyai'
          ? `${subLabel} ကို AssemblyAI ဖြင့် ဘာသာပြန်နေပါသည်...`
          : `${subLabel} ကို Gemini ဖြင့် ဘာသာပြန်နေပါသည်...`,
        (i + 0.35) / windows.length
      );

      const subResult = await fetchRecapOnce(
        {
          mode: payload.mode,
          engine,
          targetLang,
          stylePreset: overrideStyle || stylePreset,
          glossary: (overrideGlossary ?? characterNotes).trim(),
          base64: payload.base64,
          mimeType: payload.mimeType,
          durationSec: payload.durationSec,
          fileName: `${file.name} · ${subLabel}`,
        },
        signal,
        (ev) => {
          const frac = (i + Math.min(0.95, ev.percent / 100)) / windows.length;
          onSubStatus?.(`${subLabel}: ${ev.message}`, frac);
        }
      );

      if (i === 0 && subResult.title) {
        title = windows.length > 1 ? `${part.label} · ${subResult.title}` : subResult.title;
      }
      if (!detectedLanguage && subResult.detectedLanguage) {
        detectedLanguage = subResult.detectedLanguage;
      }
      if (subResult.engineUsed) {
        engineUsed = subResult.engineUsed;
      }
      paragraphs.push(...subResult.paragraphs);
      if (subResult.transcript?.trim()) {
        transcripts.push(subResult.transcript.trim());
      }
    }

    const partText = paragraphs.join('\n\n');
    const cues = buildCuesFromParts([
      {
        startSec: 0,
        endSec: Math.max(4, part.endSec - part.startSec),
        text: partText,
      },
    ]);

    return {
      title,
      paragraphs,
      transcript: transcripts.join('\n\n'),
      detectedLanguage,
      durationSec: Math.round(part.endSec - part.startSec),
      srtCues: cues,
      srtContent: buildSrtContent(cues),
      sourceLabel: `${file.name} · ${part.label}`,
      engineUsed,
    };
  };

  const synthesizePartVoice = async (
    text: string,
    voiceId: string,
    signal?: AbortSignal
  ): Promise<{ audioUrl: string; audioMime: string }> => {
    const cleanText = text.trim().slice(0, 4800);
    if (!cleanText) {
      throw new Error('အသံထုတ်ရန် ဇာတ်ညွှန်းစာသား မရှိသေးပါ။');
    }
    let res: Response;
    if (voiceId === 'dual-mm') {
      const lines = cleanText
        .split(/\n+/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 24);
      const segments = lines.map((line, idx) => ({
        text: line,
        voice: idx % 2 === 0 ? 'my-MM-ThihaNeural' : 'my-MM-NilarNeural',
      }));
      res = await fetch('/api/tts/multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          segments,
          ratePercent: 0,
          pitchHz: 0,
        }),
        signal,
      });
    } else {
      res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: cleanText,
          voice: voiceId,
          ratePercent: 0,
          pitchHz: 0,
        }),
        signal,
      });
    }
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(err?.error || 'Edge TTS အသံထုတ်၍မရပါ။');
    }
    const blob = await res.blob();
    const audioMime = blob.type || 'audio/mpeg';
    const audioUrl = URL.createObjectURL(blob);
    partDubUrlsRef.current.push(audioUrl);
    return { audioUrl, audioMime };
  };

  const handleRunWizard = async (
    opts: RecapToRecapRunOptions,
    onProgress: (percent: number, message: string, stageIdx: number) => void,
    signal: AbortSignal
  ) => {
    if (!selectedFile) {
      throw new Error('ဗီဒီယိုဖိုင်ကို အရင်ရွေးချယ်ပေးပါ။');
    }
    onProgress(12, 'ဗီဒီယိုဖိုင် စစ်ဆေးပြီး အသံခွဲထုတ်နေပါသည်...', 0);

    const recap = await recapPartWithSubSlicing(
      selectedFile,
      opts.part,
      signal,
      (msg, ratio) => {
        const pct = Math.max(15, Math.min(76, Math.round(15 + ratio * 61)));
        const stageIdx = ratio < 0.25 ? 1 : 2;
        onProgress(pct, msg, stageIdx);
      },
      opts.targetLang,
      opts.stylePreset,
      opts.glossary
    );

    onProgress(82, `${opts.voiceLabel} ဖြင့် အသံထုတ်နေပါသည်...`, 3);

    const { audioUrl, audioMime } = await synthesizePartVoice(
      recap.paragraphs.join('\n\n'),
      opts.voiceId,
      signal
    );

    setParts((prev) =>
      prev.map((p) =>
        p.id === opts.part.id
          ? {
              ...p,
              title: recap.title,
              transcript: recap.transcript,
              pastedScript: recap.paragraphs.join('\n\n'),
              srtCues: recap.srtCues,
              recapToRecapReady: true,
              targetLang: opts.targetLang,
              copyrightProtect: opts.copyrightProtect,
              dubAudioUrl: audioUrl,
              dubAudioMime: audioMime,
              dubVoiceName: opts.voiceLabel,
            }
          : p
      )
    );
    setResult(recap);
    setHistoryItems(saveRecapToHistory(recap));
    onProgress(100, 'အဆင်သင့်ဖြစ်ပါပြီ ✓', 4);
    return { recap, audioUrl, audioMime };
  };

  const handleDubPart = async (part: VideoPart) => {
    if (!selectedFile) {
      throw new Error('ဗီဒီယိုဖိုင်ကို အရင်ရွေးချယ်ပေးပါ။');
    }
    let textToSpeak = (part.pastedScript || '').trim();
    let updatedRecap: RecapResult | null = null;

    if (!textToSpeak) {
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        updatedRecap = await recapPartWithSubSlicing(
          selectedFile,
          part,
          controller.signal,
          undefined,
          part.targetLang || 'my'
        );
        textToSpeak = updatedRecap.paragraphs.join('\n\n');
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    }

    const { audioUrl, audioMime } = await synthesizePartVoice(
      textToSpeak,
      'my-MM-ThihaNeural'
    );

    setParts((prev) =>
      prev.map((p) =>
        p.id === part.id
          ? {
              ...p,
              title: updatedRecap?.title ?? p.title,
              transcript: updatedRecap?.transcript ?? p.transcript,
              pastedScript: textToSpeak,
              srtCues: updatedRecap?.srtCues ?? p.srtCues,
              dubAudioUrl: audioUrl,
              dubAudioMime: audioMime,
              dubVoiceName: 'သီဟ · Edge TTS',
            }
          : p
      )
    );

    if (updatedRecap) {
      setResult(updatedRecap);
      setHistoryItems(saveRecapToHistory(updatedRecap));
    }
  };

  const handleLoadUrlFromDrawer = async (
    url: string,
    onProgress?: (meta: LinkDownloadProgress) => void,
    signal?: AbortSignal
  ) => {
    const urlError = validateClientUrl(url);
    if (urlError) {
      throw new Error(urlError);
    }
    const res = await downloadVideoFromLink(url, onProgress, signal);
    await handleFileSelect(res.file);
    setVideoTitle(res.title);
  };

  const mergePartsToResult = (targetParts: VideoPart[], engineTag?: RecapResult['engineUsed']) => {
    const filled = targetParts.filter((p) => (p.pastedScript || '').trim().length > 0);
    if (filled.length === 0) return null;

    const mergedParagraphs = filled.flatMap((p) =>
      (p.pastedScript || '')
        .split(/\n{2,}/)
        .map((s) => s.trim())
        .filter(Boolean)
    );
    const cues = buildCuesFromParts(
      filled.map((p) => ({
        startSec: p.startSec,
        endSec: p.endSec,
        text: p.pastedScript || '',
      }))
    );
    const srtContent = buildSrtContent(cues);
    const totalDuration = Math.round(
      filled[filled.length - 1]?.endSec || cues[cues.length - 1]?.endSec || 0
    );
    const mergedTranscript = filled
      .map((p) => p.transcript?.trim() || '')
      .filter(Boolean)
      .join('\n\n');

    const titleBase = selectedFile
      ? selectedFile.name.replace(/\.[^.]+$/, '').slice(0, 36)
      : 'Recap';

    return {
      title: `${titleBase} (${filled.length} ပိုင်း)`,
      paragraphs: mergedParagraphs,
      transcript: mergedTranscript || 'အပိုင်းလိုက် ဘာသာပြန်ထားသော စာသားများဖြစ်ပါသည်။',
      detectedLanguage: '',
      durationSec: totalDuration,
      srtCues: cues,
      srtContent,
      sourceLabel: selectedFile?.name || 'Mini Recap Parts',
      engineUsed: engineTag || engine,
    } satisfies RecapResult;
  };

  const handleRecapPart = async (part: VideoPart) => {
    if (!selectedFile || isBatchRunning) return;
    setErrorMessage('');
    setResult(null);
    setStatus('processing');
    setStage('preparing');
    setPercent(10);
    setProgressMessage(`${part.label} ၏ အသံကို စက်ထဲတွင် ခွဲထုတ်နေပါသည်...`);
    scrollTo('processing');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const recap = await recapPartWithSubSlicing(
        selectedFile,
        part,
        controller.signal,
        (msg, ratio) => {
          setStage(ratio < 0.2 ? 'preparing' : ratio < 0.75 ? 'transcribing' : 'writing');
          setPercent(Math.max(10, Math.min(98, Math.round(10 + ratio * 88))));
          setProgressMessage(msg);
        }
      );

      setParts((prev) =>
        prev.map((p) =>
          p.id === part.id
            ? {
                ...p,
                title: recap.title,
                transcript: recap.transcript,
                pastedScript: recap.paragraphs.join('\n\n'),
                srtCues: recap.srtCues,
              }
            : p
        )
      );
      setResult(recap);
      setHistoryItems(saveRecapToHistory(recap));
      setStage('done');
      setPercent(100);
      setStatus('done');
      setProgressMessage('');
      if (!splitDrawerOpen) {
        scrollTo('result');
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      const raw = err instanceof Error ? err.message : '';
      let friendly = 'ဤအပိုင်းကို လုပ်ဆောင်၍ မရပါ။ ပြန်လည်ကြိုးစားပေးပါ။';
      if (raw === 'VIDEO_TOO_LONG') {
        friendly = 'ဤအပိုင်းသည် တစ်ခါတည်းပို့ရန် ၃ မိနစ်ထက် ရှည်နေပါသည်။ ၁/၂/၃ မိနစ်စီ ခွဲထုတ်ပြီး ဆက်လုပ်ပေးပါ။';
      } else if (raw === 'NO_AUDIO_TRACK') {
        friendly = 'ဤအပိုင်းတွင် အသံမပါဝင်ပါ။';
      } else if (raw === 'SEGMENT_EXTRACT_FAILED') {
        friendly = 'ဤအပိုင်း၏ အသံကို စက်ထဲမှ ခွဲထုတ်၍ မရပါ။';
      } else if (raw) {
        friendly = raw;
      }
      setStatus('error');
      setErrorMessage(friendly);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleBatchRecapAllParts = async () => {
    if (!selectedFile || parts.length === 0 || isBatchRunning) return;
    setErrorMessage('');
    batchStopRef.current = false;
    setIsBatchRunning(true);
    setStatus('processing');
    setStage('preparing');
    setPercent(5);

    const controller = new AbortController();
    abortRef.current = controller;

    const workingParts = parts.map((p) => ({ ...p }));
    const total = workingParts.length;
    let processedAny = false;

    try {
      for (let i = 0; i < total; i++) {
        if (batchStopRef.current || controller.signal.aborted) break;
        const part = workingParts[i];
        if ((part.pastedScript || '').trim().length > 0) {
          continue; // Skip already-completed parts so users can resume seamlessly
        }

        setBatchStatusText(`အပိုင်း ${i + 1} / ${total} (${part.label}) ဘာသာပြန်နေသည်...`);
        setProgressMessage(`အပိုင်း ${i + 1} / ${total} (${part.label}) ကို စတင်နေပါသည်...`);

        const recap = await recapPartWithSubSlicing(
          selectedFile,
          part,
          controller.signal,
          (msg, subRatio) => {
            const overall = Math.round(((i + subRatio) / total) * 100);
            setStage(subRatio < 0.2 ? 'preparing' : subRatio < 0.75 ? 'transcribing' : 'writing');
            setPercent(Math.max(5, Math.min(98, overall)));
            setProgressMessage(msg);
            setBatchStatusText(`အပိုင်း ${i + 1} / ${total} · ${overall}%`);
          }
        );

        processedAny = true;
        workingParts[i] = {
          ...part,
          transcript: recap.transcript,
          pastedScript: recap.paragraphs.join('\n\n'),
        };
        setParts(workingParts.map((p) => ({ ...p })));

        // Save intermediate merged result after every part so progress is never lost
        const partialMerged = mergePartsToResult(workingParts, recap.engineUsed);
        if (partialMerged) {
          setResult(partialMerged);
        }
      }

      const finalMerged = mergePartsToResult(workingParts, engine);
      if (finalMerged && (processedAny || !batchStopRef.current)) {
        setResult(finalMerged);
        setHistoryItems(saveRecapToHistory(finalMerged));
      }

      if (batchStopRef.current) {
        setStatus('idle');
        setProgressMessage('');
        setBatchStatusText('');
        setErrorMessage('ဘာသာပြန်ခြင်းကို ရပ်တန့်ထားပါသည်။ ပြီးစီးထားသော အပိုင်းများကို သိမ်းဆည်းပေးထားပြီး ပြန်ဆက်နိုင်ပါသည်။');
      } else {
        setStage('done');
        setPercent(100);
        setStatus('done');
        setProgressMessage('');
        setBatchStatusText('');
        scrollTo('result');
      }
    } catch (err) {
      if (controller.signal.aborted || batchStopRef.current) {
        setStatus('idle');
        setProgressMessage('');
      } else {
        const msg = err instanceof Error ? err.message : 'အပိုင်းလိုက် ဘာသာပြန်ရာတွင် အမှားဖြစ်သွားပါသည်။';
        setStatus('error');
        setErrorMessage(
          `${msg} (ပြီးစီးထားသော အပိုင်းများကို သိမ်းထားပြီး ကျန်သည့်အပိုင်းမှ ပြန်ဆက်နိုင်ပါသည်။)`
        );
      }
    } finally {
      setIsBatchRunning(false);
      setBatchStatusText('');
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleConfirmManualMerge = () => {
    const filled = parts.filter((p) => (p.pastedScript || '').trim().length > 0);
    if (filled.length === 0) return;

    const mergedParagraphs = filled.flatMap((p) =>
      (p.pastedScript || '')
        .split(/\n{2,}/)
        .map((s) => s.trim())
        .filter(Boolean)
    );
    const cues = buildCuesFromParts(
      filled.map((p) => ({
        startSec: p.startSec,
        endSec: p.endSec,
        text: p.pastedScript || '',
      }))
    );
    const srtContent = buildSrtContent(cues);
    const totalDuration = Math.round(
      filled[filled.length - 1]?.endSec || cues[cues.length - 1]?.endSec || 0
    );
    const mergedTranscript = filled
      .map((p) => p.transcript?.trim() || '')
      .filter(Boolean)
      .join('\n\n');

    const titleBase = selectedFile
      ? selectedFile.name.replace(/\.[^.]+$/, '').slice(0, 36)
      : 'Manual AI Recap';

    const mergedResult: RecapResult = {
      title: `${titleBase} (${filled.length} ပိုင်း)`,
      paragraphs: mergedParagraphs,
      transcript: mergedTranscript || 'Manual AI ဖြင့် ကိုယ်တိုင် အပိုင်းလိုက် ထည့်သွင်းထားပါသည်။',
      detectedLanguage: '',
      durationSec: totalDuration,
      srtCues: cues,
      srtContent,
      sourceLabel: selectedFile?.name || 'Manual AI Parts',
      engineUsed: 'manual',
    };

    setResult(mergedResult);
    setHistoryItems(saveRecapToHistory(mergedResult));
    setStatus('done');
    setStage('done');
    setPercent(100);
    scrollTo('result');
  };

  const handleSubmit = async () => {
    setErrorMessage('');
    setResult(null);

    if (mode === 'file') {
      if (!selectedFile) {
        setErrorMessage('ဗီဒီယိုဖိုင်ကို အရင်ရွေးချယ်ပေးပါ။');
        return;
      }
      if (fileDurationSec > MAX_TOTAL_DURATION_SEC + 1) {
        setErrorMessage(
          `ဗီဒီယိုသည် ၄ နာရီထက် ရှည်နေပါသည် (${formatDisplayDuration(fileDurationSec)})။ ၄ နာရီအောက် ဗီဒီယိုကို ရွေးချယ်ပေးပါ။`
        );
        return;
      }
    } else if (mode === 'url') {
      const urlError = validateClientUrl(videoUrl);
      if (urlError) {
        setErrorMessage(urlError);
        return;
      }
    } else {
      if (manualText.trim().length < 10) {
        setErrorMessage('Recap ရေးသားရန် အနည်းဆုံး စာလုံးရေ ၁၀ လုံးခန့် ထည့်သွင်းပေးပါ။');
        return;
      }
    }

    setStatus('processing');
    setStage('preparing');
    setPercent(10);
    setProgressMessage(
      mode === 'file'
        ? 'ဗီဒီယိုမှ အသံကို စက်ထဲတွင် ခွဲထုတ်နေပါသည်...'
        : mode === 'url'
          ? 'ဗီဒီယိုလင့်ခ်ကို စစ်ဆေးနေပါသည်...'
          : 'ထည့်သွင်းထားသော စာသားကို ပြင်ဆင်နေပါသည်...'
    );

    if (window.innerWidth < 1024) {
      scrollTo('processing');
    }

    try {
      let requestBody: Record<string, unknown>;

      if (mode === 'file' && selectedFile && fileDurationSec > MAX_VIDEO_DURATION_SEC + 0.5) {
        const controller = new AbortController();
        abortRef.current = controller;
        const fullPart: VideoPart = {
          id: 'full-auto',
          index: 1,
          label: 'အပြည့်အစုံ',
          startSec: 0,
          endSec: Number(fileDurationSec.toFixed(1)),
          kind: 'split',
        };
        try {
          setStage('transcribing');
          setPercent(12);
          setProgressMessage('ဗီဒီယိုရှည်ကို ၃ မိနစ်စီ အလိုအလျောက် ခွဲပြီး ဘာသာပြန်နေပါသည်...');
          const recap = await recapPartWithSubSlicing(
            selectedFile,
            fullPart,
            controller.signal,
            (msg, ratio) => {
              const pct = Math.min(96, Math.max(12, Math.round(12 + ratio * 84)));
              setPercent(pct);
              setStage(ratio < 0.72 ? 'transcribing' : 'writing');
              setProgressMessage(msg);
            }
          );
          if (controller.signal.aborted) return;
          setResult(recap);
          setHistoryItems(saveRecapToHistory(recap));
          setStage('done');
          setPercent(100);
          setStatus('done');
          setProgressMessage('');
          scrollTo('result');
        } finally {
          if (abortRef.current === controller) {
            abortRef.current = null;
          }
        }
        return;
      }

      if (mode === 'file' && selectedFile) {
        const payload = await prepareMediaPayload(selectedFile, fileDurationSec);
        requestBody = {
          mode: payload.mode,
          engine,
          stylePreset,
          glossary: characterNotes.trim(),
          base64: payload.base64,
          mimeType: payload.mimeType,
          durationSec: payload.durationSec,
          fileName: selectedFile.name,
        };
        setPercent(24);
        setStage('transcribing');
        setProgressMessage(
          engine === 'assemblyai'
            ? 'AssemblyAI သို့ အသံဖိုင် ပေးပို့နေပါသည်...'
            : 'Gemini ဖြင့် အသံကို စာသားပြောင်းရန် ပေးပို့နေပါသည်...'
        );
      } else if (mode === 'url') {
        const controller = new AbortController();
        abortRef.current = controller;
        try {
          setStage('downloading');
          setPercent(5);
          setProgressMessage('လင့်ခ်မှ ဗီဒီယိုကို တိုက်ရိုက် ဆွဲယူနေပါသည်...');
          const dl = await downloadVideoFromLink(
            videoUrl,
            (meta) => {
              const mapped = Math.min(28, Math.max(5, Math.round(5 + (meta.percent / 100) * 23)));
              setPercent(mapped);
              setProgressMessage(
                `${meta.platformLabel}: ${meta.message}${meta.speedText ? ` (${meta.speedText})` : ''}`
              );
            },
            controller.signal
          );
          if (controller.signal.aborted) return;

          setSelectedFile(dl.file);
          setVideoTitle(dl.title);
          const dlDuration = await readMediaDuration(dl.file).catch(() => 0);
          setFileDurationSec(dlDuration);

          if (dlDuration > MAX_VIDEO_DURATION_SEC + 0.5) {
            const autoParts = buildSplitParts(dlDuration, 2);
            setActiveChunkMinutes(2);
            setParts(autoParts);
            const fullPart: VideoPart = {
              id: 'full-auto',
              index: 1,
              label: 'အပြည့်အစုံ',
              startSec: 0,
              endSec: Number(dlDuration.toFixed(1)),
              kind: 'split',
            };
            setStage('transcribing');
            setPercent(30);
            setProgressMessage('ဗီဒီယိုရှည်ကို ၃ မိနစ်စီ အလိုအလျောက် ခွဲပြီး ဘာသာပြန်နေပါသည်...');
            const recap = await recapPartWithSubSlicing(
              dl.file,
              fullPart,
              controller.signal,
              (msg, ratio) => {
                const pct = Math.min(96, Math.max(30, Math.round(30 + ratio * 66)));
                setPercent(pct);
                setStage(ratio < 0.72 ? 'transcribing' : 'writing');
                setProgressMessage(msg);
              }
            );
            if (controller.signal.aborted) return;
            setResult(recap);
            setHistoryItems(saveRecapToHistory(recap));
            setStage('done');
            setPercent(100);
            setStatus('done');
            setProgressMessage('');
            scrollTo('result');
            return;
          }

          setStage('preparing');
          setPercent(30);
          setProgressMessage('ဆွဲယူပြီးသော ဗီဒီယိုမှ အသံခွဲထုတ်နေပါသည်...');
          const payload = await prepareMediaPayload(dl.file, dlDuration);
          requestBody = {
            mode: payload.mode,
            engine,
            stylePreset,
            glossary: characterNotes.trim(),
            base64: payload.base64,
            mimeType: payload.mimeType,
            durationSec: payload.durationSec,
            fileName: dl.file.name,
          };
          setPercent(38);
          setStage('transcribing');
          setProgressMessage(
            engine === 'assemblyai'
              ? 'AssemblyAI သို့ အသံဖိုင် ပေးပို့နေပါသည်...'
              : 'Gemini ဖြင့် အသံကို စာသားပြောင်းရန် ပေးပို့နေပါသည်...'
          );
        } finally {
          if (abortRef.current === controller) {
            abortRef.current = null;
          }
        }
      } else {
        const parsedSec = Number(manualDurationSec);
        requestBody = {
          mode: 'manual',
          stylePreset,
          glossary: characterNotes.trim(),
          manualText: manualText.trim(),
          durationSec:
            Number.isFinite(parsedSec) && parsedSec > 0
              ? Math.min(MAX_TOTAL_DURATION_SEC, parsedSec)
              : 0,
          fileName: 'Manual text',
        };
        setPercent(55);
        setStage('writing');
        setProgressMessage('မြန်မာ Recap ဇာတ်ညွှန်း ရေးသားနေပါသည်...');
      }

      await runRecapStream(requestBody);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const raw = err instanceof Error ? err.message : '';
      let friendly = 'လုပ်ဆောင်မှု မအောင်မြင်ပါ။ ခဏနေမှ ပြန်လည်ကြိုးစားပေးပါ။';
      if (raw === 'VIDEO_TOO_LONG') {
        friendly = `ဗီဒီယိုသည် တစ်ခါတည်းပို့ရန် ၃ မိနစ်ထက် ရှည်နေပါသည် (${formatDisplayDuration(fileDurationSec)})။ အပိုင်းခွဲ Tool ဖြင့်လည်း အပိုင်းလိုက် ရွေးချယ်နိုင်ပါသည်။`;
      } else if (raw === 'NO_AUDIO_TRACK') {
        friendly = 'ဤဗီဒီယိုထဲတွင် အသံမပါဝင်ပါ သို့မဟုတ် အသံအလွန်တိုးနေပါသည်။ အသံရှင်းလင်းသော ဗီဒီယိုကို ရွေးပေးပါ။';
      } else if (raw === 'AUDIO_EXTRACT_TOO_LARGE') {
        friendly = 'ဗီဒီယိုဖိုင် အရွယ်အစား ကြီးလွန်းပြီး အသံခွဲထုတ်၍မရပါ။ ၁၈ MB အောက် MP4 ဖိုင်ဖြင့် ပြန်စမ်းပေးပါ။';
      } else if (raw) {
        friendly = raw;
      }
      setStatus('error');
      setErrorMessage(friendly);
    }
  };

  const canSubmit =
    mode === 'file'
      ? Boolean(selectedFile) && fileDurationSec <= MAX_TOTAL_DURATION_SEC + 1
      : mode === 'url'
        ? videoUrl.trim().length > 0
        : manualText.trim().length >= 10;

  const completedPartsCount = parts.filter((p) => (p.pastedScript || '').trim().length > 0).length;

  return (
    <div className="min-h-svh flex flex-col bg-canvas text-ink">
      <Header
        hasContent={Boolean(selectedFile || videoUrl.trim() || manualText.trim() || result)}
        isProcessing={status === 'processing'}
        onReset={handleReset}
        onOpenRecapStudio={() => openRecapStudio()}
        onOpenSplitTool={() => openSplitTool(selectedFile ? 'parts' : 'entry')}
        onOpenManualAi={() => openSplitTool('manual')}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-24 sm:px-6 sm:pt-7 md:pb-12">
        {/* Cinematic Studio Hero Banner */}
        <section
          aria-labelledby="hero-heading"
          className="relative mb-6 overflow-hidden rounded-3xl border border-white/10 bg-obsidian shadow-[0_24px_60px_-30px_rgba(0,0,0,0.85)] sm:mb-8"
        >
          <img
            src={studioHeroImg}
            alt="Mini Recap cinema editing studio"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-55 sm:object-right sm:opacity-65"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#090a0e] via-[#090a0e]/88 to-[#090a0e]/35"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090a0e]/90 via-transparent to-transparent"
          />

          <div className="relative z-10 flex flex-col justify-between gap-6 p-6 sm:p-9 lg:flex-row lg:items-end lg:p-11">
            <div className="max-w-2xl">
              <p className="font-mono text-[11px] font-medium tracking-wider text-gold-bright/90">
                Cinema Studio · ၄ နာရီအထိ Auto-Slice
              </p>
              <h1
                id="hero-heading"
                className="mt-2.5 text-2xl font-bold leading-[1.35] text-white sm:text-4xl text-balance"
              >
                ဗီဒီယိုအပိုင်းခွဲ၊ Manual AI နှင့် မြန်မာ Recap စတူဒီယို
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-stone-300 sm:text-[15px]">
                ၄ နာရီအထိ ဗီဒီယိုရှည်များကို အလိုအလျောက် အပိုင်းခွဲ ဘာသာပြန်ခြင်း၊ စာလုံးအရောင်စိတ်ကြိုက်ပြောင်းခြင်း၊ သီဟ/နီလာ အသံထုတ်ခြင်းနှင့် .srt/.ass စာတန်းထိုးများကို အကန့်အသတ်မရှိ ဖန်တီးနိုင်ပါသည်။
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => openRecapStudio()}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gold px-6 py-2.5 text-sm font-bold text-obsidian shadow-[0_8px_24px_-8px_rgba(230,179,72,0.55)] transition-all duration-150 hover:bg-gold-bright active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Recap Studio ဖွင့်မယ်</span>
                </button>
                <button
                  type="button"
                  onClick={() => openSplitTool(selectedFile ? 'parts' : 'entry')}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/6 px-5 py-2.5 text-sm font-semibold text-white backdrop-blur-md transition-colors hover:border-gold/55 hover:bg-white/12 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Scissors className="h-4 w-4 text-gold-bright" aria-hidden="true" />
                  <span>အပိုင်းခွဲ Tool</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-300/90 tabular-nums lg:max-w-[260px] lg:flex-col lg:items-end lg:gap-1.5 lg:text-right">
              <span>၄ နာရီအထိ (04:00:00)</span>
              <span aria-hidden="true" className="text-gold/60 lg:hidden">·</span>
              <span>Gemini AI · AssemblyAI</span>
              <span aria-hidden="true" className="text-gold/60 lg:hidden">·</span>
              <span>Thiha &amp; Nilar Edge TTS</span>
            </div>
          </div>
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left column: Clean Upload + Compact Long Video Tool Launcher + Processing */}
          <div className="space-y-6 lg:col-span-5">
            <UploadSection
              mode={mode}
              onModeChange={handleModeChange}
              engine={engine}
              onEngineChange={handleEngineChange}
              capabilities={capabilities}
              selectedFile={selectedFile}
              fileDurationSec={fileDurationSec}
              isCheckingDuration={isCheckingDuration}
              videoUrl={videoUrl}
              onVideoUrlChange={(val) => {
                setVideoUrl(val);
                if (errorMessage) setErrorMessage('');
              }}
              manualText={manualText}
              onManualTextChange={(val) => {
                setManualText(val);
                if (errorMessage) setErrorMessage('');
              }}
              manualDurationSec={manualDurationSec}
              onManualDurationChange={setManualDurationSec}
              onFileSelect={handleFileSelect}
              onClearFile={handleClearFile}
              errorMessage={errorMessage}
              isProcessing={status === 'processing'}
              canSubmit={canSubmit}
              manualAiEnabled={manualAiEnabled}
              onManualAiToggle={handleManualAiToggle}
              onOpenSplitTool={() => openSplitTool(selectedFile ? 'parts' : 'entry')}
              onOpenApiGuide={() => setApiGuideOpen(true)}
              onSubmit={handleSubmit}
            />

            {/* Cinematic Long Video Launcher Card */}
            <section
              id="split-tool"
              aria-labelledby="split-launcher-heading"
              className="scroll-mt-20 relative overflow-hidden rounded-2xl border border-gold/35 bg-obsidian p-5 text-stone-100 shadow-[0_16px_40px_-22px_rgba(0,0,0,0.85)]"
            >
              <img
                src={studioShowcaseImg}
                alt="Cinema film reel lighting"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-35"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07080b] via-[#07080b]/85 to-[#07080b]/55"
              />

              <div className="relative z-10">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold/35 bg-gold/15 text-gold-bright backdrop-blur-sm">
                    <Scissors className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2
                      id="split-launcher-heading"
                      className="text-base font-bold text-gold-bright"
                    >
                      ဗီဒီယိုရှည် အပိုင်းခွဲ Tool
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-stone-300">
                      {selectedFile
                        ? `${selectedFile.name} · ${parts.length > 0 ? `${parts.length} ပိုင်း (ပြီးစီး ${completedPartsCount})` : 'အပိုင်းခွဲရန် အသင့်'}`
                        : '၁–၉၀ မိနစ်စီ အပိုင်းခွဲခြင်း၊ AI PeakCut၊ Recap to Recap၊ Dubbing (သီဟ/နီလာ)၊ Subtitles နှင့် Manual AI စနစ်များကို သီးသန့် မျက်နှာပြင်တွင် အသုံးပြုနိုင်ပါသည်။'}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => openRecapStudio()}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gold px-4 text-sm font-bold text-obsidian transition-colors hover:bg-gold-bright cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Recap Studio ဖွင့်မယ် (5-Tab + Thumbnail AI)</span>
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openSplitTool(selectedFile ? 'parts' : 'entry')}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-gold/40 bg-black/45 px-3 text-xs font-bold text-gold-bright backdrop-blur-sm transition-colors hover:bg-black/65 cursor-pointer"
                    >
                      <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>အပိုင်းခွဲ Tool</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openSplitTool('manual')}
                      className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-white/20 bg-black/45 px-3 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-black/65 cursor-pointer whitespace-nowrap"
                    >
                      Manual AI
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <ProcessingSection
              status={status}
              stage={stage}
              percent={percent}
              message={progressMessage}
              engine={engine}
              mode={mode}
              onCancel={handleCancel}
            />
          </div>

          {/* Right column: Result + 24h History (clean & focused) */}
          <div className="space-y-6 lg:col-span-7">
            <ResultSection
              result={result}
              speed={speed}
              subtitleStyle={subtitleStyle}
              onSubtitleStyleChange={handleSubtitleStyleChange}
              onSendToVoice={(text) => {
                setTtsText(text.slice(0, 5000));
                setActiveTool('tts');
                scrollTo('tools');
              }}
              onReset={handleReset}
            />

            <HistorySection
              items={historyItems}
              onOpen={handleOpenHistory}
              onDelete={handleDeleteHistory}
              onClearAll={handleClearAllHistory}
            />
          </div>
        </div>

        {/* Full-width Quick Tools Grid + Edge TTS Voice Studio (Thiha / Nilar) */}
        <div className="mt-6">
          <ToolsSection
            activeTool={activeTool}
            onSelectTool={setActiveTool}
            onOpenRecapStudio={() => openRecapStudio()}
            onOpenSplitView={(view) => openSplitTool(view)}
            onJumpToSplit={() => openSplitTool(selectedFile ? 'parts' : 'entry')}
            onOpenApiGuide={() => setApiGuideOpen(true)}
            capabilities={capabilities}
            selectedFile={selectedFile}
            videoTitle={videoTitle}
            characterNotes={characterNotes}
            onCharacterNotesChange={handleCharacterNotesChange}
            onUpdateResult={(updated) => {
              setResult(updated);
              setHistoryItems(saveRecapToHistory(updated));
            }}
            result={result}
            speed={speed}
            subtitleStyle={subtitleStyle}
            onSubtitleStyleChange={handleSubtitleStyleChange}
            ttsText={ttsText}
            onTtsTextChange={setTtsText}
            ttsAudioUrl={ttsAudioUrl}
            ttsAudioMime={ttsAudioMime}
            ttsAudioBlob={ttsAudioBlob}
            onTtsAudioGenerated={(url, mime, _voiceName, blob) => {
              if (ttsUrlRef.current && ttsUrlRef.current !== url) {
                URL.revokeObjectURL(ttsUrlRef.current);
              }
              ttsUrlRef.current = url;
              setTtsAudioUrl(url);
              setTtsAudioMime(mime);
              setTtsAudioBlob(blob ?? null);
            }}
            onApplyGeneratedRecap={(recap) => {
              setResult(recap);
              setHistoryItems(saveRecapToHistory(recap));
              setTtsText(recap.paragraphs.join('\n\n').slice(0, 5000));
              setStatus('done');
              setStage('done');
              setPercent(100);
              scrollTo('result');
            }}
          />
        </div>
      </main>

      {/* Focused Long Video Split Tool Workspace (opens on demand — zero main-page clutter) */}
      <LongVideoSplitDrawer
        open={splitDrawerOpen}
        initialView={splitDrawerView}
        onClose={() => setSplitDrawerOpen(false)}
        file={selectedFile}
        videoTitle={videoTitle}
        onVideoTitleChange={setVideoTitle}
        durationSec={fileDurationSec}
        parts={parts}
        onPartsChange={setParts}
        activeChunkMinutes={activeChunkMinutes}
        onActiveChunkChange={setActiveChunkMinutes}
        canvas={canvas}
        onCanvasChange={setCanvas}
        speed={speed}
        onSpeedChange={setSpeed}
        subtitleStyle={subtitleStyle}
        onSubtitleStyleChange={handleSubtitleStyleChange}
        engine={engine}
        onEngineChange={handleEngineChange}
        capabilities={capabilities}
        stylePreset={stylePreset}
        onStylePresetChange={setStylePreset}
        characterNotes={characterNotes}
        onCharacterNotesChange={handleCharacterNotesChange}
        watermark={watermark}
        onWatermarkChange={handleWatermarkChange}
        watermarkLogoUrl={watermarkLogoUrl}
        onWatermarkLogoSelect={handleWatermarkLogoSelect}
        bgm={bgm}
        onBgmChange={setBgm}
        bgmFile={bgmFile}
        onBgmFileSelect={setBgmFile}
        savedProjects={savedProjects}
        onDeleteSavedProject={(id) => setSavedProjects(removeSavedProject(id))}
        onFileSelect={handleFileSelect}
        onLoadUrl={handleLoadUrlFromDrawer}
        isProcessing={status === 'processing'}
        isBatchRunning={isBatchRunning}
        batchStatusText={batchStatusText}
        onBatchRecapAll={handleBatchRecapAllParts}
        onStopBatch={handleStopBatch}
        onRecapPart={handleRecapPart}
        onOpenRecapForPart={(part) => {
          setSplitDrawerOpen(false);
          openRecapStudio({
            title: `${videoTitle || selectedFile?.name || 'Mini Recap'} · ${part.label}`,
            startSec: part.startSec,
            endSec: part.endSec,
            partId: part.id,
          });
        }}
        onRunWizard={handleRunWizard}
        onDubPart={handleDubPart}
        onConfirmManualMerge={handleConfirmManualMerge}
        onRestoreBackup={(backup) => {
          setVideoTitle(backup.title);
          setActiveChunkMinutes(backup.chunkMinutes);
          setParts(backup.parts);
          if (backup.canvas) setCanvas(backup.canvas);
          if (backup.speed) setSpeed(backup.speed);
          if (backup.subtitleStyle) handleSubtitleStyleChange(backup.subtitleStyle);
          if (backup.watermark) handleWatermarkChange(backup.watermark);
          if (backup.bgm) setBgm(backup.bgm);
          if (backup.stylePreset) setStylePreset(backup.stylePreset);
          handleCharacterNotesChange(backup.characterNotes || '');
          if (backup.durationSec > 0 && !selectedFile) {
            setFileDurationSec(backup.durationSec);
          }
        }}
        onViewInResult={(recap) => {
          setResult(recap);
          setStatus('done');
          setStage('done');
          setPercent(100);
          scrollTo('result');
        }}
      />

      {/* Focused 5-Tab Recap Studio (opens on demand when clicking Recap) */}
      <RecapStudioDrawer
        open={recapStudioOpen}
        onClose={() => setRecapStudioOpen(false)}
        initialFile={selectedFile}
        initialTitle={recapStudioTarget.title || videoTitle}
        initialStartSec={recapStudioTarget.startSec}
        initialEndSec={recapStudioTarget.endSec}
        onFileSelect={handleFileSelect}
        engine={engine}
        onEngineChange={handleEngineChange}
        capabilities={capabilities}
        canvas={canvas}
        onCanvasChange={setCanvas}
        subtitleStyle={subtitleStyle}
        onSubtitleStyleChange={handleSubtitleStyleChange}
        watermark={watermark}
        onWatermarkChange={handleWatermarkChange}
        watermarkLogoUrl={watermarkLogoUrl}
        onWatermarkLogoSelect={handleWatermarkLogoSelect}
        bgm={bgm}
        onBgmChange={setBgm}
        bgmFile={bgmFile}
        onBgmFileSelect={setBgmFile}
        stylePreset={stylePreset}
        characterNotes={characterNotes}
        onApplyRecapResult={(recap) => {
          setResult(recap);
          setHistoryItems(saveRecapToHistory(recap));
          setStatus('done');
          setStage('done');
          setPercent(100);
          if (recapStudioTarget.partId) {
            setParts((prev) =>
              prev.map((p) =>
                p.id === recapStudioTarget.partId
                  ? {
                      ...p,
                      title: recap.title,
                      transcript: recap.transcript,
                      pastedScript: recap.paragraphs.join('\n\n'),
                      srtCues: recap.srtCues,
                    }
                  : p
              )
            );
          }
        }}
        onOpenManualEditor={
          selectedFile
            ? () => {
                if (parts.length === 0) {
                  setParts([
                    {
                      id: 'studio-part-1',
                      index: 1,
                      label: 'အပိုင်း 1',
                      startSec: recapStudioTarget.startSec || 0,
                      endSec:
                        recapStudioTarget.endSec || Math.max(10, fileDurationSec || 60),
                      kind: 'split',
                    },
                  ]);
                }
                openSplitTool('editor');
              }
            : undefined
        }
      />

      <ApiSettingsModal
        open={apiGuideOpen}
        onClose={() => setApiGuideOpen(false)}
        capabilities={capabilities}
        onRefreshCapabilities={refreshCapabilities}
      />

      <footer className="mt-auto border-t border-white/8 py-5 pb-20 md:pb-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-ink-muted sm:px-6">
          <span className="font-display font-bold text-gold-bright">
            Mini Recap
          </span>
          <span>တစ်ဦးတည်းသုံး ၂၄ နာရီ Recap စတူဒီယို · ဗီဒီယိုဖိုင်များကို ဆာဗာတွင် မသိမ်းဆည်းပါ</span>
        </div>
      </footer>

      {/* Mobile Fixed Thumb-Zone Bottom Navigation Dock */}
      <nav
        aria-label="အမြန်သွားရန်"
        className="fixed bottom-0 left-0 right-0 z-30 grid h-[58px] grid-cols-4 border-t border-white/10 bg-canvas/92 backdrop-blur-xl md:hidden"
      >
        <button
          type="button"
          onClick={() => scrollTo('upload')}
          className="flex flex-col items-center justify-center gap-0.5 text-ink-secondary active:text-gold-bright cursor-pointer"
        >
          <Home className="h-5 w-5" aria-hidden="true" />
          <span className="text-[10px] font-medium">ပင်မ</span>
        </button>
        <button
          type="button"
          onClick={() => openRecapStudio()}
          className="flex flex-col items-center justify-center gap-0.5 text-gold-bright cursor-pointer"
        >
          <Sparkles className="h-5 w-5" aria-hidden="true" />
          <span className="text-[10px] font-semibold">Recap</span>
        </button>
        <button
          type="button"
          onClick={() => openSplitTool(selectedFile ? 'parts' : 'entry')}
          className="flex flex-col items-center justify-center gap-0.5 text-ink-secondary active:text-gold-bright cursor-pointer"
        >
          <Scissors className="h-5 w-5" aria-hidden="true" />
          <span className="text-[10px] font-medium">အပိုင်းခွဲ</span>
        </button>
        <button
          type="button"
          onClick={() => scrollTo('tools')}
          className="flex flex-col items-center justify-center gap-0.5 text-ink-secondary active:text-gold-bright cursor-pointer"
        >
          <Wrench className="h-5 w-5" aria-hidden="true" />
          <span className="text-[10px] font-medium">Tools</span>
        </button>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
