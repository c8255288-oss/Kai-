import type {
  BgmConfig,
  CanvasSettings,
  RecapStylePreset,
  SubtitleStyleConfig,
  VideoPart,
  WatermarkConfig,
} from '../types/recap';

export interface ProjectDraftBackup {
  schemaVersion: 1;
  savedAt: number;
  title: string;
  fileName: string;
  durationSec: number;
  chunkMinutes: number | null;
  parts: VideoPart[];
  canvas: CanvasSettings;
  speed: number;
  subtitleStyle: SubtitleStyleConfig;
  watermark: WatermarkConfig;
  bgm: BgmConfig;
  stylePreset: RecapStylePreset;
  characterNotes: string;
}

function sanitizePartForBackup(part: VideoPart): VideoPart {
  return {
    id: part.id,
    index: part.index,
    label: part.label,
    startSec: part.startSec,
    endSec: part.endSec,
    kind: part.kind,
    peakScore: part.peakScore,
    transcript: part.transcript,
    pastedScript: part.pastedScript,
    title: part.title,
    srtCues: part.srtCues,
    recapToRecapReady: part.recapToRecapReady,
    targetLang: part.targetLang,
    copyrightProtect: part.copyrightProtect,
    dubVoiceName: part.dubVoiceName,
    clipSegments: part.clipSegments,
    blurRegion: part.blurRegion,
    copyrightEffect: part.copyrightEffect,
    // Drop ephemeral blob: URLs so JSON stays small and safe across reloads
    voiceLines: part.voiceLines?.map((vl) => ({
      ...vl,
      audioUrl: vl.audioUrl && !vl.audioUrl.startsWith('blob:') ? vl.audioUrl : undefined,
    })),
  };
}

export function buildProjectDraftBackup(input: Omit<ProjectDraftBackup, 'schemaVersion' | 'savedAt'>): ProjectDraftBackup {
  return {
    schemaVersion: 1,
    savedAt: Date.now(),
    title: input.title || input.fileName || 'Mini Recap Project',
    fileName: input.fileName || '',
    durationSec: Math.max(0, Number(input.durationSec) || 0),
    chunkMinutes: input.chunkMinutes ?? null,
    parts: (input.parts || []).map(sanitizePartForBackup),
    canvas: input.canvas,
    speed: Math.max(0.5, Math.min(2, Number(input.speed) || 1)),
    subtitleStyle: input.subtitleStyle,
    watermark: input.watermark,
    bgm: input.bgm,
    stylePreset: input.stylePreset,
    characterNotes: input.characterNotes || '',
  };
}

export function triggerDraftBackupDownload(backup: ProjectDraftBackup): void {
  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const safeName = (backup.title || 'mini-recap')
    .replace(/[^\w\u1000-\u109F-]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 60);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName || 'mini-recap'}-draft.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function parseProjectDraftBackup(file: File): Promise<ProjectDraftBackup> {
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Draft ဖိုင်အရွယ်အစား အလွန်ကြီးလွန်းပါသည်။ (အများဆုံး 15 MB)');
  }
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('JSON Draft ဖိုင်ပုံစံ မမှန်ကန်ပါ။');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Draft ဖိုင်အချက်အလက် မမှန်ကန်ပါ။');
  }
  const obj = parsed as Partial<ProjectDraftBackup>;
  if (obj.schemaVersion !== 1 || !Array.isArray(obj.parts)) {
    throw new Error('Mini Recap Draft ဖိုင် အမှန်မဟုတ်ပါ။');
  }
  return obj as ProjectDraftBackup;
}
