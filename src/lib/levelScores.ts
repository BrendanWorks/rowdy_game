/**
 * Best score per level, kept on this device so the finale after the last level
 * can add up a whole run. Keyed by playlist id, so swapping a level's playlist
 * doesn't carry an old score over to its replacement.
 */
const STORAGE_KEY = 'rowdy_level_scores';

export type LevelScores = Record<number, number>;

export function getLevelScores(): LevelScores {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object') return {};
    const scores: LevelScores = {};
    for (const [id, score] of Object.entries(parsed)) {
      if (typeof score === 'number' && Number.isFinite(score)) scores[Number(id)] = score;
    }
    return scores;
  } catch {
    return {};
  }
}

export function saveLevelScore(playlistId: number, score: number): void {
  const scores = getLevelScores();
  const best = Math.max(Math.round(score), scores[playlistId] ?? 0);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...scores, [playlistId]: best }));
  } catch {
    // Storage blocked or full: the finale shows a dash for this level
  }
}

/** Titles by grand total. A full run tops out at 12,500 (10 levels x 5 rounds x 250). */
export function getFinaleTitle(total: number): string {
  if (total >= 10000) return 'Absolute legend';
  if (total >= 7000) return 'Certified menace';
  if (total >= 4000) return 'Bad influence';
  return 'Mostly harmless';
}
