import type { SavedLongVideoProject } from '../types/recap';

const STORAGE_KEY = 'mini-recap-saved-projects-v1';
const MAX_PROJECTS = 20;

export function loadSavedProjects(): SavedLongVideoProject[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SavedLongVideoProject => {
        if (!item || typeof item !== 'object') return false;
        const rec = item as Partial<SavedLongVideoProject>;
        return typeof rec.id === 'string' && typeof rec.title === 'string';
      })
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, MAX_PROJECTS);
  } catch {
    return [];
  }
}

export function upsertSavedProject(
  project: SavedLongVideoProject
): SavedLongVideoProject[] {
  const existing = loadSavedProjects().filter(
    (item) => item.id !== project.id && item.fileName !== project.fileName
  );
  const next = [project, ...existing].slice(0, MAX_PROJECTS);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}

export function removeSavedProject(id: string): SavedLongVideoProject[] {
  const next = loadSavedProjects().filter((item) => item.id !== id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}
