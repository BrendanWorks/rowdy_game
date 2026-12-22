import ReactGA from 'react-ga4';

// Initialize GA4
export const initGA = () => {
  const measurementId = import.meta.env.VITE_GA_MEASUREMENT_ID;

  if (measurementId) {
    ReactGA.initialize(measurementId, {
      gaOptions: {
        anonymizeIp: true,
      },
    });
  }
};

// Track page views
export const trackPageView = (path: string) => {
  ReactGA.send({ hitType: 'pageview', page: path });
};

export type EventParams = Record<string, string | number | boolean | undefined>;

interface GaEventOptions {
  category: string;
  action: string;
  label?: string;
  value?: number;
  nonInteraction?: boolean;
}

/**
 * Sends a GA4 event with custom parameters.
 *
 * react-ga4's object form of `event()` reads only category/action/label/value/
 * nonInteraction/transport and silently drops every other key, so the custom
 * params these call sites pass never reached GA4. The name+params form below
 * emits the same `gtag('event', action, {event_category, event_label, value})`
 * that the object form produced, with the custom params merged in — the core
 * fields are unchanged, so existing reports keep working.
 */
export function gaEvent(
  { category, action, label, value, nonInteraction }: GaEventOptions,
  params?: EventParams
) {
  const payload: EventParams = { event_category: category };

  if (label) payload.event_label = label;
  if (typeof value === 'number') payload.value = value;
  if (typeof nonInteraction === 'boolean') payload.non_interaction = nonInteraction;

  ReactGA.event(action, { ...payload, ...params });
}

// Enhanced game analytics
export const analytics = {
  // ============================================================================
  // GAME LIFECYCLE
  // ============================================================================

  gameStarted: (gameName: string, gameId: number) => {
    gaEvent(
      { category: 'Game', action: 'game_started', label: gameName, value: gameId },
      { game_id: gameId, game_name: gameName }
    );
  },

  puzzleCompleted: (
    gameName: string,
    roundNumber: number,
    puzzleNumber: number,
    score: number,
    timeRemaining: number,
    isPerfect: boolean
  ) => {
    // Main completion event
    gaEvent(
      {
        category: 'Game',
        action: 'puzzle_completed',
        label: `${gameName} - R${roundNumber}P${puzzleNumber}`,
        value: score,
      },
      {
        game_name: gameName,
        round_number: roundNumber,
        puzzle_number: puzzleNumber,
        score: score,
        time_remaining: timeRemaining,
        is_perfect: isPerfect,
      }
    );

    // Milestone events for funnel analysis
    if (puzzleNumber === 1) {
      gaEvent(
        { category: 'Milestone', action: 'completed_puzzle_1', label: gameName },
        { game_name: gameName, round_number: roundNumber }
      );
    } else if (puzzleNumber === 5) {
      gaEvent(
        { category: 'Milestone', action: 'completed_puzzle_5', label: gameName },
        { game_name: gameName, round_number: roundNumber }
      );
    }

    // Perfect puzzle tracking
    if (isPerfect) {
      gaEvent(
        { category: 'Achievement', action: 'perfect_puzzle', label: gameName },
        { game_name: gameName, round_number: roundNumber, puzzle_number: puzzleNumber }
      );
    }
  },

  // ============================================================================
  // ROUND COMPLETION TRACKING
  // ============================================================================

  roundCompleted: (
    gameName: string,
    roundNumber: number,
    totalScore: number,
    perfectRound: boolean,
    averageTimePerPuzzle: number
  ) => {
    // Main round completion
    gaEvent(
      {
        category: 'Game',
        action: 'round_completed',
        label: `${gameName} - Round ${roundNumber}`,
        value: totalScore,
      },
      {
        game_name: gameName,
        round_number: roundNumber,
        total_score: totalScore,
        perfect_round: perfectRound,
        avg_time_per_puzzle: averageTimePerPuzzle,
      }
    );

    // Milestone events for funnel analysis
    if (roundNumber === 1) {
      gaEvent({
        category: 'Milestone',
        action: 'completed_round_1',
        label: gameName,
        value: totalScore,
      });
    } else if (roundNumber === 5) {
      gaEvent({
        category: 'Milestone',
        action: 'completed_round_5',
        label: gameName,
        value: totalScore,
      });
    }

    // Perfect round tracking
    if (perfectRound) {
      gaEvent(
        { category: 'Achievement', action: 'perfect_round', label: gameName },
        { game_name: gameName, round_number: roundNumber, total_score: totalScore }
      );
    }
  },

  roundScore: (
    gameName: string,
    roundNumber: number,
    score: number,
    maxPossibleScore: number,
    puzzlesCompleted: number
  ) => {
    const scorePercentage = Math.round((score / maxPossibleScore) * 100);

    gaEvent(
      {
        category: 'Score',
        action: 'round_score',
        label: `${gameName} - Round ${roundNumber}`,
        value: score,
      },
      {
        game_name: gameName,
        round_number: roundNumber,
        score: score,
        max_possible_score: maxPossibleScore,
        score_percentage: scorePercentage,
        puzzles_completed: puzzlesCompleted,
      }
    );

    // Track score tiers for analysis
    if (scorePercentage >= 90) {
      gaEvent(
        { category: 'Score', action: 'high_round_score', label: gameName, value: score },
        { round_number: roundNumber }
      );
    } else if (scorePercentage < 50) {
      gaEvent(
        { category: 'Score', action: 'low_round_score', label: gameName, value: score },
        { round_number: roundNumber }
      );
    }
  },

  roundSuccess: (
    gameName: string,
    roundNumber: number,
    success: boolean,
    score: number,
    timeSpent: number
  ) => {
    gaEvent(
      {
        category: 'Game',
        action: success ? 'round_success' : 'round_failure',
        label: `${gameName} - Round ${roundNumber}`,
        value: score,
      },
      {
        game_name: gameName,
        round_number: roundNumber,
        success: success,
        score: score,
        time_spent: timeSpent,
      }
    );
  },

  // ============================================================================
  // GAME COMPLETION
  // ============================================================================

  gameCompleted: (
    gameName: string,
    totalScore: number,
    perfectGame: boolean,
    totalTimePlayed: number
  ) => {
    gaEvent(
      { category: 'Game', action: 'game_completed', label: gameName, value: totalScore },
      {
        game_name: gameName,
        total_score: totalScore,
        perfect_game: perfectGame,
        total_time_played: totalTimePlayed,
      }
    );

    // Track full game completion as milestone
    gaEvent({
      category: 'Milestone',
      action: 'completed_full_game',
      label: gameName,
      value: totalScore,
    });

    if (perfectGame) {
      gaEvent(
        { category: 'Achievement', action: 'perfect_game', label: gameName },
        { total_score: totalScore }
      );
    }
  },

  // ============================================================================
  // DROP-OFF TRACKING
  // ============================================================================

  gameAbandoned: (
    gameName: string,
    roundNumber: number,
    puzzleNumber: number,
    currentScore: number,
    timePlayedSeconds: number
  ) => {
    gaEvent(
      {
        category: 'Game',
        action: 'game_abandoned',
        label: `${gameName} - R${roundNumber}P${puzzleNumber}`,
        value: currentScore,
      },
      {
        game_name: gameName,
        round_number: roundNumber,
        puzzle_number: puzzleNumber,
        score_at_quit: currentScore,
        time_played: timePlayedSeconds,
      }
    );

    // Track specific drop-off points
    gaEvent(
      {
        category: 'Dropoff',
        action: `quit_at_r${roundNumber}p${puzzleNumber}`,
        label: gameName,
      },
      { game_name: gameName, round_number: roundNumber, puzzle_number: puzzleNumber }
    );
  },

  signedIn: (provider: string) => {
    gaEvent({ category: 'User', action: 'signed_in', label: provider });
  },

  signedOut: () => {
    gaEvent({ category: 'User', action: 'signed_out' });
  },

  sessionDuration: (
    gameName: string,
    durationSeconds: number,
    roundsCompleted: number,
    puzzlesCompleted: number
  ) => {
    gaEvent(
      {
        category: 'Engagement',
        action: 'session_duration',
        label: gameName,
        value: Math.round(durationSeconds),
      },
      {
        game_name: gameName,
        duration_seconds: durationSeconds,
        rounds_completed: roundsCompleted,
        puzzles_completed: puzzlesCompleted,
      }
    );

    // Track engagement tiers
    if (durationSeconds > 300) { // 5+ minutes
      gaEvent({
        category: 'Engagement',
        action: 'high_engagement',
        label: gameName,
        value: Math.round(durationSeconds),
      });
    }
  },
};
