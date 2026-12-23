import {
  completeGameSession,
  createGameSession,
  insertLeaderboardEntry,
  saveAllRoundResults,
} from './supabaseHelpers';
import { logClientError } from './errorLogger';

// Signing in reloads the page or opens a new tab, so a guest's finished level
// waits in the browser until they come back signed in.

const STORAGE_KEY = 'rowdy_pending_score';
const MAX_AGE_MS = 24 * 60 * 60 * 1000; // an email sign-in link lasts this long

export interface PendingScore {
  playlistId: number | null;
  session: { totalScore: number; maxPossible: number; percentage: number };
  grade: string;
  playtimeSeconds: number;
  results: Parameters<typeof saveAllRoundResults>[2];
}

function store(score: PendingScore, savedAt: number): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ score, savedAt }));
  } catch {
    // storage unavailable: signing in still works, but this score is lost
  }
}

export function keepScoreForSignIn(score: PendingScore): void {
  store(score, Date.now());
}

export function forgetPendingScore(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // storage unavailable: nothing was kept
  }
}

/** Saves the level a guest finished before signing in, if there is one */
export async function savePendingScore(userId: string): Promise<void> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    // Taken out first, so two open tabs can't both save it
    localStorage.removeItem(STORAGE_KEY);

    const { score, savedAt } = JSON.parse(raw) as { score: PendingScore; savedAt: number };
    if (Date.now() - savedAt > MAX_AGE_MS) return;

    const created = await createGameSession(userId);
    if (!created.success || !created.data) {
      store(score, savedAt); // nothing was saved, so try again next sign-in
      throw new Error(created.error);
    }

    const { session, results } = score;
    await completeGameSession(
      created.data.id,
      session.totalScore,
      session.maxPossible,
      session.percentage,
      score.grade,
      results.length,
      score.playtimeSeconds
    );
    await saveAllRoundResults(created.data.id, userId, results);
    const entry = await insertLeaderboardEntry({
      userId,
      score: Math.round(session.totalScore),
      playlistId: score.playlistId,
      roundCount: results.length,
    });
    if (!entry.success) throw new Error(entry.error);
  } catch (error) {
    logClientError(error, { source: 'savePendingScore' });
  }
}
