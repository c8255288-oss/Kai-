export interface GlossaryEntry {
  id: string;
  source: string;
  burmese: string;
  role?: string;
  gender?: 'male' | 'female' | 'other';
  note?: string;
}

export interface GlossarySeries {
  id: string;
  name: string;
  entries: GlossaryEntry[];
  updatedAt: number;
}

export const GLOSSARY_SERIES_STORAGE_KEY = 'mini-recap-glossary-series-v1';
export const ACTIVE_GLOSSARY_NOTES_KEY = 'mini-recap-active-character-notes-v1';

export const CHINA_DRAMA_STARTER_ENTRIES: Array<Omit<GlossaryEntry, 'id'>> = [
  { source: '总裁', burmese: 'CEO သူဌေး', role: 'အလုပ်အကိုင်', gender: 'other' },
  { source: '夫人', burmese: 'သခင်မ', role: 'ဂုဏ်ပုဒ်', gender: 'female' },
  { source: '少爷', burmese: 'သခင်လေး', role: 'ဂုဏ်ပုဒ်', gender: 'male' },
  { source: '小姐', burmese: 'မမလေး', role: 'ဂုဏ်ပုဒ်', gender: 'female' },
  { source: '师傅', burmese: 'ဆရာ', role: 'ဂုဏ်ပုဒ်', gender: 'male' },
  { source: '师兄', burmese: 'အစ်ကိုကြီး', role: 'ဂုဏ်ပုဒ်', gender: 'male' },
  { source: '师姐', burmese: 'အစ်မကြီး', role: 'ဂုဏ်ပုဒ်', gender: 'female' },
  { source: '老板', burmese: 'သူဌေး', role: 'အလုပ်အကိုင်', gender: 'other' },
  { source: '医生', burmese: 'ဆရာဝန်', role: 'အလုပ်အကိုင်', gender: 'other' },
  { source: '管家', burmese: 'အိမ်တော်ထိန်း', role: 'အလုပ်အကိုင်', gender: 'other' },
];

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function createGlossaryEntry(
  source: string,
  burmese: string,
  extra?: Partial<Omit<GlossaryEntry, 'id' | 'source' | 'burmese'>>
): GlossaryEntry {
  return {
    id: makeId('char'),
    source: source.trim(),
    burmese: burmese.trim(),
    role: extra?.role?.trim() || '',
    gender: extra?.gender || 'other',
    note: extra?.note?.trim() || '',
  };
}

export function createGlossarySeries(name: string, entries: GlossaryEntry[] = []): GlossarySeries {
  return {
    id: makeId('series'),
    name: name.trim() || 'ဇာတ်လမ်းအသစ်',
    entries,
    updatedAt: Date.now(),
  };
}

export function loadGlossarySeries(): GlossarySeries[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GLOSSARY_SERIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is GlossarySeries => Boolean(s && typeof s === 'object' && typeof s.name === 'string'))
      .map((s) => ({
        id: typeof s.id === 'string' && s.id ? s.id : makeId('series'),
        name: s.name.trim().slice(0, 80) || 'ဇာတ်လမ်း',
        entries: Array.isArray(s.entries)
          ? s.entries
              .filter(
                (e): e is GlossaryEntry =>
                  Boolean(e && typeof e === 'object' && typeof e.source === 'string' && typeof e.burmese === 'string')
              )
              .map((e) => ({
                id: typeof e.id === 'string' && e.id ? e.id : makeId('char'),
                source: e.source.trim().slice(0, 80),
                burmese: e.burmese.trim().slice(0, 80),
                role: typeof e.role === 'string' ? e.role.trim().slice(0, 40) : '',
                gender: (e.gender === 'male'
                  ? 'male'
                  : e.gender === 'female'
                    ? 'female'
                    : 'other') as 'male' | 'female' | 'other',
                note: typeof e.note === 'string' ? e.note.trim().slice(0, 120) : '',
              }))
              .filter((e) => e.source && e.burmese)
          : [],
        updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : Date.now(),
      }));
  } catch {
    return [];
  }
}

export function saveGlossarySeries(list: GlossarySeries[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GLOSSARY_SERIES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function loadActiveCharacterNotes(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(ACTIVE_GLOSSARY_NOTES_KEY) || '';
  } catch {
    return '';
  }
}

export function saveActiveCharacterNotes(notes: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (notes.trim()) {
      window.localStorage.setItem(ACTIVE_GLOSSARY_NOTES_KEY, notes);
    } else {
      window.localStorage.removeItem(ACTIVE_GLOSSARY_NOTES_KEY);
    }
  } catch {
    // ignore
  }
}

export function formatGlossaryPrompt(entries: GlossaryEntry[], seriesName?: string): string {
  const valid = entries.filter((e) => e.source.trim() && e.burmese.trim());
  if (valid.length === 0) return '';
  const header = seriesName?.trim()
    ? `Series: ${seriesName.trim()}\nAlways keep these exact Burmese names consistent:`
    : 'Always keep these exact Burmese character names consistent:';
  const lines = valid.map((e) => {
    const tags: string[] = [];
    if (e.role?.trim()) tags.push(e.role.trim());
    if (e.gender === 'male') tags.push('အမျိုးသား');
    if (e.gender === 'female') tags.push('အမျိုးသမီး');
    if (e.note?.trim()) tags.push(e.note.trim());
    const meta = tags.length > 0 ? ` (${tags.join(', ')})` : '';
    return `- ${e.source.trim()} → ${e.burmese.trim()}${meta}`;
  });
  return [header, ...lines].join('\n').slice(0, 2400);
}

export function countGlossaryLines(notes: string): number {
  if (!notes.trim()) return 0;
  return notes
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && (l.includes('→') || l.includes('->') || l.includes('=') || l.startsWith('-')))
    .length;
}

/**
 * Parses bulk lines like:
 *   林凡 = လင်းဖန်
 *   Gu Wei -> ကူးဝေ (မင်းသား)
 *   苏晴: စုချင်း
 */
export function parseQuickBulkEntries(raw: string): GlossaryEntry[] {
  const out: GlossaryEntry[] = [];
  const lines = raw.split(/\r?\n+/);
  for (const line of lines) {
    const cleaned = line.replace(/^[-•*\d.)\s]+/, '').trim();
    if (!cleaned) continue;
    const match = cleaned.match(/^(.+?)\s*(?:→|->|=>|=|:|：)\s*(.+)$/);
    if (!match) continue;
    const source = match[1].trim();
    let burmesePart = match[2].trim();
    let role = '';
    const roleMatch = burmesePart.match(/^(.*?)\s*[（(]([^）)]+)[）)]\s*$/);
    if (roleMatch && roleMatch[1].trim()) {
      burmesePart = roleMatch[1].trim();
      role = roleMatch[2].trim();
    }
    if (source && burmesePart) {
      out.push(createGlossaryEntry(source, burmesePart, { role }));
    }
  }
  return out;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSourceRegex(source: string): RegExp {
  const escaped = escapeRegExp(source.trim());
  const isAsciiWord = /^[A-Za-z0-9\s.'-]+$/.test(source.trim());
  return isAsciiWord
    ? new RegExp(`\\b${escaped}\\b`, 'gi')
    : new RegExp(escaped, 'g');
}

export function findInconsistentNames(
  text: string,
  entries: GlossaryEntry[]
): Array<{ entry: GlossaryEntry; hits: number }> {
  if (!text.trim() || entries.length === 0) return [];
  const results: Array<{ entry: GlossaryEntry; hits: number }> = [];
  for (const entry of entries) {
    if (!entry.source.trim() || !entry.burmese.trim()) continue;
    if (entry.source.trim() === entry.burmese.trim()) continue;
    const matches = text.match(buildSourceRegex(entry.source));
    if (matches && matches.length > 0) {
      results.push({ entry, hits: matches.length });
    }
  }
  return results;
}

export function applyGlossaryReplacements(
  text: string,
  entries: GlossaryEntry[]
): { text: string; count: number } {
  if (!text || entries.length === 0) return { text, count: 0 };
  // Replace longer names first to avoid partial collisions
  const sorted = [...entries]
    .filter((e) => e.source.trim() && e.burmese.trim() && e.source.trim() !== e.burmese.trim())
    .sort((a, b) => b.source.length - a.source.length);

  let next = text;
  let totalCount = 0;
  for (const e of sorted) {
    const rx = buildSourceRegex(e.source);
    next = next.replace(rx, () => {
      totalCount++;
      return e.burmese.trim();
    });
  }
  return { text: next, count: totalCount };
}

export function exportGlossaryJson(series: GlossarySeries): void {
  const payload = JSON.stringify(
    {
      format: 'mini-recap-glossary-v1',
      name: series.name,
      entries: series.entries,
      exportedAt: new Date().toISOString(),
    },
    null,
    2
  );
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = series.name.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 40) || 'glossary';
  a.href = url;
  a.download = `glossary-${safeName}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function parseGlossaryJson(raw: string): GlossarySeries | null {
  try {
    const data = JSON.parse(raw) as {
      name?: string;
      entries?: Array<Partial<GlossaryEntry>>;
    };
    if (!data || !Array.isArray(data.entries)) return null;
    const entries = data.entries
      .filter((e) => typeof e.source === 'string' && typeof e.burmese === 'string')
      .map((e) =>
        createGlossaryEntry(String(e.source), String(e.burmese), {
          role: typeof e.role === 'string' ? e.role : '',
          gender: e.gender === 'male' || e.gender === 'female' ? e.gender : 'other',
          note: typeof e.note === 'string' ? e.note : '',
        })
      )
      .filter((e) => e.source && e.burmese);
    if (entries.length === 0) return null;
    return createGlossarySeries(String(data.name || 'Imported Series'), entries);
  } catch {
    return null;
  }
}
