interface AnonymousSession {
  currentPlaylistId: number;
  completedRounds: number;
  roundScores: Array<{
    gameId: string;
    gameName: string;
    rawScore: number;
    maxScore: number;
    normalizedScore: number;
    grade: string;
  }>;
  lastUpdated: number;
  orderVersion?: number;
}

const STORAGE_KEY = 'rowdy_anonymous_session';

// The order levels are played in. Level numbers, "next level" and the finale all
// follow this list; playlists.sequence_order in the database only sorts Debug Mode.
// 1=Junk Food(42), 2=Silver Screen(54), 3=Booze(45), 4=Sports(46), 5=Money(47),
// 6=Music(43), 7=Hipsters(48), 8=Health(49), 9=Wildly Inappropriate(22), 10=Crazy World(52)
//
// Ids must be active playlists; a deactivated one still loads, since
// loadPlaylist fetches by id.
const PLAYLIST_SEQUENCE = [42, 54, 45, 46, 47, 43, 48, 49, 22, 52];

// Wildly Inappropriate used to be Level 1 and Music Level 3. Someone who was
// about to play one of them, or had just finished it, goes on here instead, so
// the move doesn't carry them past levels they haven't played.
const RESUME_AFTER_MOVE: Record<number, number> = { 22: 42, 43: 54 };

// Saved with a player's place, to tell places saved before the move
const ORDER_VERSION = 2;

const levelAfter = (playlistId: number): number =>
  PLAYLIST_SEQUENCE[(PLAYLIST_SEQUENCE.indexOf(playlistId) + 1) % PLAYLIST_SEQUENCE.length];

export const anonymousSessionManager = {
  get(): AnonymousSession | null {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      if (!data) return null;
      const session: AnonymousSession = JSON.parse(data);
      if (session.orderVersion === ORDER_VERSION) return session;
      const { currentPlaylistId } = session;
      return { ...session, currentPlaylistId: RESUME_AFTER_MOVE[currentPlaylistId] ?? currentPlaylistId };
    } catch {
      return null;
    }
  },

  save(session: AnonymousSession): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...session, orderVersion: ORDER_VERSION }));
    } catch {
    }
  },

  update(updates: Partial<AnonymousSession>): void {
    const current = this.get() || {
      currentPlaylistId: PLAYLIST_SEQUENCE[0],
      completedRounds: 0,
      roundScores: [],
      lastUpdated: Date.now()
    };
    this.save({ ...current, ...updates, lastUpdated: Date.now() });
  },

  clear(): void {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
    }
  },

  getCurrentPlaylistId(): number {
    const session = this.get();
    return session?.currentPlaylistId || PLAYLIST_SEQUENCE[0];
  },

  // Takes the finished level, so calling it twice can't skip one
  advancePastPlaylist(finished: number): number {
    const next = levelAfter(finished);
    this.update({ currentPlaylistId: next, completedRounds: 0, roundScores: [] });
    return next;
  },

  // Where a signed-in player goes next. Takes their finished levels, newest first
  nextAfterFinished(finished: number[]): number {
    const last = finished[0];
    const next = levelAfter(last);
    const resume = RESUME_AFTER_MOVE[last];
    if (!resume || this.getCurrentPlaylistId() === next) return next;

    // Finished in the new order if the level before it came first
    const before = finished.find(id => id !== last);
    return before !== undefined && levelAfter(before) === last ? next : resume;
  },

  isLastPlaylist(): boolean {
    const current = this.getCurrentPlaylistId();
    const currentIndex = PLAYLIST_SEQUENCE.indexOf(current);
    return currentIndex === PLAYLIST_SEQUENCE.length - 1;
  },

  reset(): void {
    this.save({
      currentPlaylistId: PLAYLIST_SEQUENCE[0],
      completedRounds: 0,
      roundScores: [],
      lastUpdated: Date.now()
    });
  },

  // Debug helper
  getPlaylistSequence(): number[] {
    return [...PLAYLIST_SEQUENCE];
  },

  // Debug helper to see what's next
  getNextPlaylistId(): number {
    return levelAfter(this.getCurrentPlaylistId());
  }
};
