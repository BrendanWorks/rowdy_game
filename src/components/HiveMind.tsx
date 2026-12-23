import React, { useState, useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import { supabase } from '../lib/supabase';
import { motion, AnimatePresence } from 'framer-motion';
import { GameHandle } from '../lib/gameTypes';
import { playHiveMystery, stopTimerCountdown, stopHurryUp } from '../lib/sounds';
import { setTimeout, clearTimeout } from '../lib/gameClock';

interface Choice {
  text: string;
  percentage: number;
  is_joke?: boolean; // Our own gag answer, not survey data: no percentage, no points
}

interface Question {
  question: string;
  choices: Choice[];
  reveal_note?: string; // Punchline shown once the bars finish
}

interface HiveMindProps {
  puzzleId?: string;
  onScoreUpdate: (score: number, maxScore: number) => void;
  onComplete: (finalScore: number, maxScore: number) => void;
  timeRemaining: number;
}

// ============================================================
// Constants & Helpers
// ============================================================

const TIMING = {
  BAR_DELAY: 0.4,        // Delay between each bar animation start
  BAR_DURATION: 0.8,     // Duration of bar fill animation
  REVEAL_PAUSE: 2.5,     // Time to show results before advancing
  PUNCHLINE_PAUSE: 4,    // Longer when there is a punchline to read
};

const POINTS = {
  FIRST: 200,
  SECOND: 100,
  THIRD: 25,
};

interface ButtonStateStyle {
  className: string;
  glow: React.CSSProperties;
}

// Jokes sit below every real answer, whatever percentage is stored on them
const shareOf = (choice: Choice): number => (choice.is_joke ? -1 : choice.percentage);

// Determine button styling based on game state
const getButtonStateStyle = (
  isWinner: boolean,
  isSelected: boolean,
  revealState: boolean,
  barsComplete: boolean
): ButtonStateStyle => {
  let className = "p-2.5 sm:p-3 rounded-lg text-sm sm:text-base font-medium text-left transition-all duration-500 border-2";

  if (barsComplete) {
    if (isWinner) {
      className += " bg-green-500/20 border-green-500 text-white";
    } else if (isSelected && !isWinner) {
      className += " bg-red-500/20 border-red-500 text-white/70";
    } else {
      className += " bg-black/50 border-cyan-400/20 text-gray-400";
    }
  } else if (revealState && isSelected) {
    // Show the tap registered while the bars are still filling
    className = className.replace("duration-500", "duration-100") + " bg-cyan-500/20 border-cyan-400 text-cyan-300";
  } else if (revealState) {
    className += " bg-black/50 border-cyan-400/30 text-white";
  } else {
    className += " bg-black/50 hover:bg-cyan-500/10 text-white border-cyan-400/30 hover:border-cyan-400";
  }

  const glowStyle: React.CSSProperties = barsComplete && isWinner
    ? { boxShadow: '0 0 15px rgba(34, 197, 94, 0.5)' }
    : barsComplete && isSelected && !isWinner
    ? { boxShadow: '0 0 15px rgba(239, 68, 68, 0.5)' }
    : isSelected
    ? { boxShadow: '0 0 10px rgba(0, 255, 255, 0.3)' }
    : {};

  return { className, glow: glowStyle };
};

// Get background color for animation bar
const getBarBgColor = (
  isWinner: boolean,
  isSelected: boolean,
  barsComplete: boolean
): string => {
  if (barsComplete && isWinner) return 'bg-green-500/30';
  if (barsComplete && isSelected) return 'bg-red-500/20';
  return 'bg-cyan-500/20';
};

// Get percentage text color
const getPercentageTextColor = (
  isWinner: boolean,
  barsComplete: boolean
): string => {
  return barsComplete && isWinner ? 'text-green-400' : 'text-white/60';
};

// ============================================================
// Component
// ============================================================

const HiveMind = forwardRef<GameHandle, HiveMindProps>(({
  puzzleId,
  onScoreUpdate,
  onComplete
}, ref) => {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [revealState, setRevealState] = useState(false);
  const [barsComplete, setBarsComplete] = useState(false);
  const [totalScore, setTotalScore] = useState(0);
  const [loading, setLoading] = useState(true);
  // Synchronous guard: revealState updates async, so a double-tap would run
  // handleGuess twice and schedule two advance timeouts, skipping a question
  const guessLockRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  useEffect(() => { onCompleteRef.current = onComplete; }, [onComplete]);

  // A puzzle with no questions must end the round, not strand it on the
  // loading screen until the wrapper timer expires
  useEffect(() => {
    if (loading || questions.length > 0) return;
    const t = setTimeout(() => onCompleteRef.current(0, 0), 1200);
    return () => clearTimeout(t);
  }, [loading, questions.length]);

  useImperativeHandle(ref, () => ({
    getGameScore: () => ({ score: totalScore, maxScore: questions.length * 200 }),
    onGameEnd: () => {
      onComplete(totalScore, questions.length * 200);
    },
    canSkipQuestion: false,
    pauseTimer: revealState
  }));

  // Load Data
  useEffect(() => {
    const fetchPuzzle = async () => {
      let query = supabase
        .from('puzzles')
        .select('*')
        .eq('game_type', 'hive_mind')
        .eq('is_playable', true);

      if (puzzleId) {
        query = query.eq('id', puzzleId);
      }

      const { data, error } = await query.limit(1).maybeSingle();

      if (data && !error && data.metadata?.questions) {
        setQuestions(data.metadata.questions);
      }
      setLoading(false);
    };

    fetchPuzzle();
  }, [puzzleId]);

  const currentQuestion = questions[currentIndex];

  // Logic for the Reveal Phase
  const handleGuess = (choiceText: string) => {
    if (revealState || guessLockRef.current) return;
    guessLockRef.current = true;

    stopTimerCountdown();
    stopHurryUp();
    setTimeout(() => playHiveMystery(), 300);

    setSelectedChoice(choiceText);
    setRevealState(true);
    setBarsComplete(false);

    // Calculate Points
    // Rank by how many answers beat this one, so tied answers score the same
    const chosen = currentQuestion.choices.find(c => c.text === choiceText);
    if (!chosen) return;
    const rank = currentQuestion.choices.filter(c => shareOf(c) > shareOf(chosen)).length;

    const pointsMap = [POINTS.FIRST, POINTS.SECOND, POINTS.THIRD];
    const points = !chosen.is_joke && rank < 3 ? pointsMap[rank] : 0;

    const newScore = totalScore + points;
    const maxScore = questions.length * 200;
    setTotalScore(newScore);
    onScoreUpdate(newScore, maxScore);

    // Calculate when the last bar finishes animating
    const numChoices = currentQuestion.choices.length;
    const lastBarFinish = (numChoices - 1) * TIMING.BAR_DELAY + TIMING.BAR_DURATION;

    setTimeout(() => {
      setBarsComplete(true);
    }, lastBarFinish * 1000);

    // Move to next or complete after bars finish + showcase time
    setTimeout(() => {
      if (currentIndex < questions.length - 1) {
        setRevealState(false);
        setBarsComplete(false);
        setSelectedChoice(null);
        setCurrentIndex(prev => Math.min(prev + 1, questions.length - 1));
        guessLockRef.current = false;
      } else {
        onComplete(newScore, questions.length * 200);
      }
    }, (lastBarFinish + (currentQuestion.reveal_note ? TIMING.PUNCHLINE_PAUSE : TIMING.REVEAL_PAUSE)) * 1000);
  };

  if (loading || !currentQuestion) {
    return (
      <div className="h-full bg-black flex items-center justify-center p-3">
        <div className="text-center text-cyan-400">
          <div style={{ textShadow: '0 0 10px #00ffff' }}>
            LOADING SWARM...
          </div>
        </div>
      </div>
    );
  }

  // Sort for sequential animation (lowest % to highest %)
  const animationOrder = [...currentQuestion.choices].sort((a, b) => shareOf(a) - shareOf(b));
  const winnerText = [...currentQuestion.choices].sort((a, b) => shareOf(b) - shareOf(a))[0].text;

  return (
    <div className="h-full bg-black flex items-start justify-center pt-4 p-3 sm:p-4 overflow-y-auto">
      <div className="text-center max-w-2xl w-full text-white select-none space-y-3">
        
        {/* QUESTION - Direct, no subtitle */}
        <h3 className="text-2xl sm:text-3xl font-bold text-white" style={{ textShadow: '0 0 10px rgba(0, 255, 255, 0.5)' }}>
          {currentQuestion.question}
        </h3>

        {/* SUBTITLE - becomes the punchline after the reveal. Fixed height so the answers don't jump */}
        <div className="min-h-12 flex items-center justify-center">
          {barsComplete && currentQuestion.reveal_note ? (
            <motion.p
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="text-yellow-300 text-base sm:text-lg font-bold leading-tight"
            >
              {currentQuestion.reveal_note}
            </motion.p>
          ) : (
            <p className="text-cyan-300/70 text-xs sm:text-sm italic">
              What did most people say?
            </p>
          )}
        </div>

        {/* ANSWER BUTTONS */}
        <div className="grid grid-cols-1 gap-2">
          {currentQuestion.choices.map((choice) => {
            const isWinner = choice.text === winnerText;
            const isSelected = selectedChoice === choice.text;
            const animIndex = animationOrder.findIndex(c => c.text === choice.text);
            const { className, glow } = getButtonStateStyle(isWinner, isSelected, revealState, barsComplete);

            return (
              <button
                key={choice.text}
                disabled={revealState}
                onClick={() => handleGuess(choice.text)}
                className={`${className} relative overflow-hidden`}
                style={glow}
              >
                <AnimatePresence>
                  {revealState && (
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: choice.is_joke ? 0 : `${choice.percentage}%` }}
                      transition={{
                        duration: TIMING.BAR_DURATION,
                        delay: animIndex * TIMING.BAR_DELAY,
                        ease: "easeOut"
                      }}
                      className={`absolute inset-0 z-0 h-full transition-colors duration-500 ${getBarBgColor(isWinner, isSelected, barsComplete)}`}
                    />
                  )}
                </AnimatePresence>

                <div className="relative z-10 flex justify-between items-center">
                  <span>{choice.text}</span>
                  {revealState && (
                    <motion.span
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: (animIndex * TIMING.BAR_DELAY) + 0.5 }}
                      className={`text-xs font-bold shrink-0 pl-2 ${getPercentageTextColor(isWinner, barsComplete)}`}
                    >
                      {choice.is_joke ? 'We made this up' : `${choice.percentage}%`}
                    </motion.span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

      </div>
    </div>
  );
});

HiveMind.displayName = 'HiveMind';
export default HiveMind;