import type { RecapResult, TargetLanguage } from '../types/recap';

export interface JobHistoryItem {
  id: string;
  createdAt: string;
  title: string;
  fileName: string;
  durationSec: number;
  outputLang: TargetLanguage;
  thumbnailHook?: string;
  thumbnailPreview?: string;
  caption?: string;
  hashtags?: string[];
  result: RecapResult;
}

const STORAGE_KEY = 'mini_recap_job_history_v1';
const MAX_ITEMS = 20;

export function loadJobHistory(): JobHistoryItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is JobHistoryItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as JobHistoryItem).id === 'string' &&
        typeof (item as JobHistoryItem).title === 'string' &&
        Boolean((item as JobHistoryItem).result)
    );
  } catch {
    return [];
  }
}

function persist(items: JobHistoryItem[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
  } catch {
    // If localStorage quota is tight, retry without thumbnails
    try {
      const stripped = items.slice(0, MAX_ITEMS).map((it) => ({
        ...it,
        thumbnailPreview: undefined,
      }));
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stripped));
    } catch {
      // ignore storage errors gracefully
    }
  }
}

export function saveJobHistoryItem(
  item: Omit<JobHistoryItem, 'id' | 'createdAt'>
): JobHistoryItem[] {
  const existing = loadJobHistory();
  const next: JobHistoryItem = {
    ...item,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  const updated = [next, ...existing].slice(0, MAX_ITEMS);
  persist(updated);
  return updated;
}

export function deleteJobHistoryItem(id: string): JobHistoryItem[] {
  const updated = loadJobHistory().filter((it) => it.id !== id);
  persist(updated);
  return updated;
}

export function clearJobHistory(): JobHistoryItem[] {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  return [];
}

export function formatHistoryDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('my-MM', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}
