import type { RecapHistoryItem, RecapResult } from '../types/recap';

const STORAGE_KEY = 'mini-recap-history-24h';
export const HISTORY_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_HISTORY_ITEMS = 50;

export function loadRecentHistory(): RecapHistoryItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - HISTORY_TTL_MS;
    const valid = parsed.filter((item): item is RecapHistoryItem => {
      if (!item || typeof item !== 'object') return false;
      const candidate = item as Partial<RecapHistoryItem>;
      return (
        typeof candidate.id === 'string' &&
        typeof candidate.createdAt === 'number' &&
        candidate.createdAt >= cutoff &&
        Boolean(candidate.result && Array.isArray(candidate.result.paragraphs))
      );
    });
    if (valid.length !== parsed.length) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(valid));
    }
    return valid.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export function saveRecapToHistory(result: RecapResult): RecapHistoryItem[] {
  const existing = loadRecentHistory();
  const nextItem: RecapHistoryItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
    result,
  };
  const updated = [nextItem, ...existing].slice(0, MAX_HISTORY_ITEMS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors cleanly so recap generation never fails
  }
  return updated;
}

export function removeHistoryItem(id: string): RecapHistoryItem[] {
  const existing = loadRecentHistory();
  const updated = existing.filter((item) => item.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore
  }
  return updated;
}

export function clearAllHistory(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function formatRelativeBurmese(timestamp: number): string {
  const diffMs = Math.max(0, Date.now() - timestamp);
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'ယခုလေးတင်';
  if (diffMin < 60) return `${diffMin} မိနစ်အကြာ`;
  const diffHours = Math.floor(diffMin / 60);
  return `${diffHours} နာရီအကြာ`;
}

export function formatRemainingBurmese(timestamp: number): string {
  const remainingMs = Math.max(0, timestamp + HISTORY_TTL_MS - Date.now());
  const hours = Math.floor(remainingMs / 3600000);
  const mins = Math.floor((remainingMs % 3600000) / 60000);
  if (hours > 0) {
    return `${hours} နာရီ ${mins} မိနစ် ကျန်`;
  }
  return `${Math.max(1, mins)} မိနစ် ကျန်`;
}
