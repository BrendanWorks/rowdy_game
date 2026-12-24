import {
  completeGameSession,
  createGameSession,
  insertLeaderboardEntry,
  saveAllRoundResults,
} from './supabaseHelpers';

/** A signed-in player's finished level, and which parts are already saved */
export interface LevelSave {
  sessionId: string | null;
  userId: string;
  playlistId: number | null;
  session: {
    totalScore: number;
    maxPossible: number;
    percentage: number;
    grade: string;
    playtimeSeconds: number;
  };
  results: Parameters<typeof saveAllRoundResults>[2];
  roundCount: number;
  sessionDone?: boolean;
  roundsDone?: boolean;
  leaderboardDone?: boolean;
  /** Why the last try didn't finish, for the error log */
  lastError?: string;
}

/**
 * Saves whatever isn't saved yet. Returns null when it all is, or what's left
 * to try again, so a retry can't count anything twice. The helpers report
 * problems in their result and don't throw.
 */
export async function saveLevel(save: LevelSave): Promise<LevelSave | null> {
  const left: LevelSave = { ...save, lastError: undefined };
  const check = <T extends { success: boolean; error?: string }>(result: T): T => {
    if (!result.success) left.lastError ??= result.error;
    return result;
  };

  // First, because the next level depends on it
  if (!left.leaderboardDone) {
    left.leaderboardDone = check(await insertLeaderboardEntry({
      userId: left.userId,
      score: Math.round(left.session.totalScore),
      playlistId: left.playlistId,
      roundCount: left.roundCount,
    })).success;
  }

  if (!left.sessionId) {
    left.sessionId = check(await createGameSession(left.userId)).data?.id ?? null;
  }
  if (left.sessionId && !left.sessionDone) {
    left.sessionDone = check(await completeGameSession(
      left.sessionId,
      left.session.totalScore,
      left.session.maxPossible,
      left.session.percentage,
      left.session.grade,
      left.roundCount,
      left.session.playtimeSeconds
    )).success;
  }
  if (left.sessionId && !left.roundsDone) {
    left.roundsDone = check(await saveAllRoundResults(left.sessionId, left.userId, left.results)).success;
  }

  return left.leaderboardDone && left.sessionDone && left.roundsDone ? null : left;
}
