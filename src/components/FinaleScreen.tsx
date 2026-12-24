import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { audioManager } from '../lib/audioManager';
import TipLink from './TipLink';
import { getFinaleTitle, LevelScores } from '../lib/levelScores';

const FIRST_ROW_MS = 500;
const ROW_INTERVAL_MS = 280;
const FINISH_DELAY_MS = 400;
const CONFETTI_MS = 5500;
const CONFETTI_COLORS = ['#ef4444', '#00ffff', '#facc15', '#ff7ac0'];
const SHARE_URL = 'https://rowdy.games';

interface FinaleScreenProps {
  /** Playlist ids in level order */
  levelIds: number[];
  scores: LevelScores;
  onPlayAgain: () => void;
  onShowLeaderboard: () => void;
}

function Confetti() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
    const { width, height } = canvas;

    const pieces = Array.from({ length: 120 }, (_, i) => ({
      x: Math.random() * width,
      y: -Math.random() * height * 0.6,
      fall: 0.14 + Math.random() * 0.16,
      drift: (Math.random() - 0.5) * 0.08,
      angle: Math.random() * Math.PI * 2,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    }));

    let raf = 0;
    let last = performance.now();
    const endAt = last + CONFETTI_MS;

    const draw = (now: number) => {
      const dt = Math.min(now - last, 50);
      last = now;
      ctx.clearRect(0, 0, width, height);
      if (now >= endAt) return;
      ctx.globalAlpha = Math.min(1, (endAt - now) / 800);
      for (const p of pieces) {
        p.y += p.fall * dt;
        p.x += p.drift * dt;
        p.angle += 0.006 * dt;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.fillStyle = p.color;
        ctx.fillRect(-5, -2.5, 10, 5);
        ctx.restore();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none z-10" />;
}

export default function FinaleScreen({ levelIds, scores, onPlayAgain, onShowLeaderboard }: FinaleScreenProps) {
  const [reducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [revealed, setRevealed] = useState(reducedMotion ? levelIds.length : 0);
  const [finished, setFinished] = useState(reducedMotion);
  const [names, setNames] = useState<Record<number, string>>({});
  const [shareNote, setShareNote] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  const levelCount = levelIds.length;
  const isFullRun = levelIds.every(id => scores[id] !== undefined);
  const bestScore = Math.max(0, ...levelIds.map(id => scores[id] ?? 0));
  const total = useMemo(() => levelIds.reduce((sum, id) => sum + (scores[id] ?? 0), 0), [levelIds, scores]);
  const shownTotal = levelIds.slice(0, revealed).reduce((sum, id) => sum + (scores[id] ?? 0), 0);
  // Without every level's score the total is too low to judge fairly
  const title = isFullRun ? getFinaleTitle(total) : null;

  useEffect(() => {
    let cancelled = false;
    supabase
      .from('playlists')
      .select('id, name')
      .in('id', levelIds)
      .then(({ data }) => {
        if (cancelled || !data) return;
        setNames(Object.fromEntries(data.map(p => [p.id, p.name])));
      });
    return () => { cancelled = true; };
  }, [levelIds]);

  useEffect(() => {
    audioManager.loadSound('tile-chink', '/sounds/global/SoundBlowClub.mp3', 3);
    audioManager.loadSound('bonus-pizzaz', '/sounds/global/round-complete.mp3', 2);
    if (reducedMotion) return;

    const timers = Array.from({ length: levelCount }, (_, i) =>
      window.setTimeout(() => {
        setRevealed(i + 1);
        audioManager.play('tile-chink', 0.3);
      }, FIRST_ROW_MS + i * ROW_INTERVAL_MS)
    );
    timers.push(window.setTimeout(() => {
      setFinished(true);
      audioManager.play('bonus-pizzaz', 0.5);
    }, FIRST_ROW_MS + (levelCount - 1) * ROW_INTERVAL_MS + FINISH_DELAY_MS));
    return () => timers.forEach(clearTimeout);
  }, [levelCount, reducedMotion]);

  // On very short screens, keep the level being counted in view
  useEffect(() => {
    const list = listRef.current;
    if (!list || reducedMotion) return;
    const row = list.querySelectorAll('li')[revealed - 1];
    if (!row) return;
    const hidden = row.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
    if (hidden > 0) list.scrollTop += hidden;
  }, [revealed, finished, reducedMotion]);

  const handleShare = async () => {
    const text = `I beat all ${levelCount} levels of Rowdy with ${total.toLocaleString()} points.${title ? ` ${title}.` : ''}`;
    // Computers can have a share menu too, but copying is more useful there
    const isTouch = window.matchMedia('(pointer: coarse)').matches;
    if (isTouch && navigator.share) {
      try {
        await navigator.share({ text, url: SHARE_URL });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${SHARE_URL}`);
      setShareNote('Copied! Now go brag.');
    } catch {
      setShareNote("Couldn't copy that. Try a screenshot instead.");
    }
  };

  const fadeStyle = {
    opacity: finished ? 1 : 0,
    visibility: finished ? 'visible' : 'hidden',
    transition: 'opacity 500ms ease',
  } as const;

  return (
    <div className="relative w-full bg-black flex flex-col items-center text-center px-4" style={{ height: '100%' }}>
      {finished && !reducedMotion && <Confetti />}

      <div className="flex-shrink-0 pt-4 pb-2">
        <p
          className="text-3xl sm:text-5xl font-black text-red-500 uppercase tracking-widest leading-none"
          style={{ textShadow: '0 0 40px #ef4444' }}
        >
          ROWDY
        </p>
        <h1
          className="text-3xl sm:text-4xl font-bold text-cyan-400 mt-1"
          style={{ textShadow: '0 0 20px #00ffff' }}
        >
          You beat Rowdy!
        </h1>
        <p className="text-sm text-cyan-200/80">
          All {levelCount} levels. Your mother would be so proud.
        </p>
      </div>

      <div ref={listRef} className="flex-1 min-h-0 w-full max-w-md overflow-y-auto">
        <ol className="flex flex-col gap-1 [@media(max-height:740px)]:gap-0.5">
          {levelIds.map((id, i) => {
            const score = scores[id];
            const isBest = finished && bestScore > 0 && score === bestScore;
            return (
              <li
                key={id}
                className="flex items-center justify-between gap-3 px-3 py-1 [@media(max-height:740px)]:py-0 rounded-md border text-sm text-white"
                style={{
                  borderColor: isBest ? '#fbbf24' : 'rgba(0,255,255,0.3)',
                  opacity: i < revealed ? 1 : 0.2,
                  transition: 'opacity 250ms ease, border-color 250ms ease',
                }}
              >
                <span className="truncate">{i + 1}. {names[id] ?? `Level ${i + 1}`}</span>
                <span className="font-bold text-yellow-400 tabular-nums">
                  {score === undefined
                    ? <><span aria-hidden="true">–</span><span className="sr-only">no score saved</span></>
                    : score.toLocaleString()}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      <div
        className="flex-shrink-0 w-full max-w-md pt-2"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 12px)' }}
      >
        <p className="text-xs text-cyan-200/80">Grand total</p>
        <p
          className="text-5xl font-black text-yellow-400 tabular-nums leading-none"
          style={{ textShadow: '0 0 20px #fbbf24' }}
        >
          {shownTotal.toLocaleString()}
        </p>
        {title && (
          <p className="text-lg font-bold text-pink-400 mt-1" style={{ ...fadeStyle, textShadow: '0 0 15px #ec4899' }}>
            {title}
          </p>
        )}

        <div className="flex flex-col gap-2 [@media(max-height:620px)]:gap-1 mt-2" style={fadeStyle}>
          <button
            onClick={handleShare}
            className="w-full py-3 [@media(max-height:620px)]:py-2 bg-red-600 text-white font-bold rounded-xl active:scale-[0.97] transition-transform touch-manipulation"
          >
            Share my score
          </button>
          <p role="status" className={shareNote ? 'text-sm text-cyan-200' : 'sr-only'}>{shareNote}</p>
          <button
            onClick={onPlayAgain}
            className="w-full py-2.5 [@media(max-height:620px)]:py-1.5 border-2 border-cyan-400 text-cyan-400 font-bold rounded-xl active:scale-[0.97] transition-transform touch-manipulation"
          >
            Play again from Level 1
          </button>
          <button
            onClick={onShowLeaderboard}
            className="w-full py-2 text-sm text-cyan-200/80 underline underline-offset-4 touch-manipulation"
          >
            See the leaderboard
          </button>
          <TipLink />
        </div>
      </div>
    </div>
  );
}
