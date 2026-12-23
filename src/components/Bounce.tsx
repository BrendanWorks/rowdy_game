import { useState, useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import { audioManager } from '../lib/audioManager';
import { createFixedStep } from '../lib/fixedStep';
import { setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame } from '../lib/gameClock';

const CANVAS_WIDTH = 400;
const CANVAS_HEIGHT = 600;
const BALL_RADIUS = 12;
const GRAVITY = 0.4;
const JUMP_FORCE = -11;
const SPRING_JUMP_FORCE = -22;
const PLATFORM_WIDTH = 75;
const PLATFORM_HEIGHT = 12;
const STAR_COUNT = 80;
const SAFE_START_Y = 500;
const MAX_SCORE = 9999;

const DIFFICULTY_THRESHOLDS = [
  { score: 0,    platformGap: 90, speed: 1.0,  specialChance: 0.15, powerUpChance: 0.08 },
  { score: 500,  platformGap: 85, speed: 1.15, specialChance: 0.25, powerUpChance: 0.12 },
  { score: 1000, platformGap: 80, speed: 1.3,  specialChance: 0.35, powerUpChance: 0.15 },
  { score: 1500, platformGap: 75, speed: 1.5,  specialChance: 0.45, powerUpChance: 0.18 },
  { score: 2500, platformGap: 70, speed: 1.8,  specialChance: 0.55, powerUpChance: 0.20 },
];

interface Platform {
  x: number;
  y: number;
  id: number;
  type: 'normal' | 'spring' | 'breakable' | 'moving';
  isBroken?: boolean;
  vx?: number;
}

interface PowerUp {
  x: number;
  y: number;
  id: number;
  type: 'shield' | 'magnet' | 'slowmo';
  collected?: boolean;
}

interface Star {
  x: number;
  y: number;
  size: number;
  speed: number;
  brightness: number;
}

interface BounceProps {
  onComplete?: (score: number, maxScore: number, timeRemaining?: number) => void;
  timeRemaining?: number;
  duration?: number;
}

const Bounce = forwardRef<any, BounceProps>((props, ref) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playAreaRef = useRef<HTMLDivElement>(null);
  const [gameState, setGameState] = useState<'idle' | 'countdown' | 'playing' | 'gameOver'>('idle');
  const [countdown, setCountdown] = useState(3);
  const [score, setScore] = useState(0);
  const [displayLives, setDisplayLives] = useState(3);
  const [combo, setCombo] = useState(0);
  const [activeEffects, setActiveEffects] = useState<{
    shield: number;
    magnet: number;
    slowmo: number;
  }>({ shield: 0, magnet: 0, slowmo: 0 });
  const [showTouchHint, setShowTouchHint] = useState(false);

  const ballRef = useRef({ x: 200, y: 0, vx: 0, vy: 0, trail: [] as any[] });
  const platformsRef = useRef<Platform[]>([]);
  const powerUpsRef = useRef<PowerUp[]>([]);
  const starsRef = useRef<Star[]>([]);
  const tiltRef = useRef(0);
  const scoreRef = useRef(0);
  const exactScoreRef = useRef(0);
  const livesRef = useRef(3);
  const comboRef = useRef(0);
  const comboTimerRef = useRef(0);
  const completedRef = useRef(false);

  const shieldActiveRef = useRef(false);
  const magnetActiveRef = useRef(false);
  const slowmoActiveRef = useRef(false);
  const shieldTimerRef = useRef(0);
  const magnetTimerRef = useRef(0);
  const slowmoTimerRef = useRef(0);

  const gameSpeedRef = useRef(1.0);

  const hudFrameRef = useRef(0);

  useEffect(() => {
    const loadAudio = async () => {
      await audioManager.loadSound('uy_bounce',    '/sounds/ranky/select_optimized.mp3', 4);
      await audioManager.loadSound('uy_spring',    '/sounds/snake/powerup_gold.mp3', 2);
      await audioManager.loadSound('uy_powerup',   '/sounds/snake/powerup_special.mp3', 2);
      await audioManager.loadSound('uy_shield',    '/sounds/snake/gobble_optimized.mp3', 2);
      await audioManager.loadSound('uy_life_lost', '/sounds/global/lose_1.mp3', 2);
      await audioManager.loadSound('uy_gameover',  '/sounds/snake/game_end.mp3', 1);
    };
    loadAudio();
  }, []);

  useImperativeHandle(ref, () => ({
    getGameScore: () => ({ score: scoreRef.current, maxScore: MAX_SCORE }),
    onGameEnd: () => { triggerGameOver(); },
    hideTimer: true,
  }));

  const triggerGameOver = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    audioManager.play('uy_gameover', 0.7);
    setGameState('gameOver');
    setTimeout(() => {
      props.onComplete?.(scoreRef.current, MAX_SCORE, props.timeRemaining);
    }, 2000);
  };

  const initStarfield = () => {
    const stars: Star[] = [];
    for (let i = 0; i < STAR_COUNT; i++) {
      stars.push({
        x: Math.random() * CANVAS_WIDTH,
        y: Math.random() * CANVAS_HEIGHT,
        size: Math.random() * 2 + 0.5,
        speed: Math.random() * 0.5 + 0.2,
        brightness: Math.random() * 0.5 + 0.5,
      });
    }
    starsRef.current = stars;
  };

  const getCurrentDifficulty = () => {
    const current = scoreRef.current;
    for (let i = DIFFICULTY_THRESHOLDS.length - 1; i >= 0; i--) {
      if (current >= DIFFICULTY_THRESHOLDS[i].score) return DIFFICULTY_THRESHOLDS[i];
    }
    return DIFFICULTY_THRESHOLDS[0];
  };

  const generatePlatform = (y: number): Platform => {
    const diff = getCurrentDifficulty();
    const rand = Math.random();

    let type: Platform['type'] = 'normal';
    if (rand < diff.specialChance) {
      const typeRoll = Math.random();
      if (typeRoll < 0.4) type = 'spring';
      else if (typeRoll < 0.7) type = 'breakable';
      else type = 'moving';
    }

    const platform: Platform = {
      x: Math.random() * (CANVAS_WIDTH - PLATFORM_WIDTH),
      y,
      id: Math.random(),
      type,
    };

    if (type === 'moving') {
      platform.vx = (Math.random() > 0.5 ? 1 : -1) * (1 + Math.random() * 1.5);
    }

    return platform;
  };

  const generatePowerUp = (y: number): PowerUp | null => {
    const diff = getCurrentDifficulty();
    if (Math.random() > diff.powerUpChance) return null;

    const typeRoll = Math.random();
    let type: PowerUp['type'] = 'shield';
    if (typeRoll < 0.33) type = 'shield';
    else if (typeRoll < 0.66) type = 'magnet';
    else type = 'slowmo';

    return {
      x: Math.random() * (CANVAS_WIDTH - 30) + 15,
      y: y - 50,
      id: Math.random(),
      type,
    };
  };

  const resetBall = (isNewGame = false) => {
    const startX = CANVAS_WIDTH / 2;
    const startY = SAFE_START_Y - 40;

    ballRef.current = { x: startX, y: startY, vx: 0, vy: JUMP_FORCE * 0.7, trail: [] };

    if (isNewGame) {
      scoreRef.current = 0;
      exactScoreRef.current = 0;
      setScore(0);
      livesRef.current = 3;
      setDisplayLives(3);
      comboRef.current = 0;
      setCombo(0);
      shieldActiveRef.current = false;
      magnetActiveRef.current = false;
      slowmoActiveRef.current = false;
      shieldTimerRef.current = 0;
      magnetTimerRef.current = 0;
      slowmoTimerRef.current = 0;
      gameSpeedRef.current = 1.0;
      completedRef.current = false;
      setActiveEffects({ shield: 0, magnet: 0, slowmo: 0 });
      initStarfield();
    }

    const startPlatforms: Platform[] = [];
    startPlatforms.push({
      x: startX - PLATFORM_WIDTH / 2,
      y: SAFE_START_Y,
      id: Math.random(),
      type: 'normal',
    });
    for (let i = 1; i < 10; i++) {
      startPlatforms.push(generatePlatform(SAFE_START_Y - i * 90));
    }
    platformsRef.current = startPlatforms;
    powerUpsRef.current = [];
  };

  const startSequence = async () => {
    if (typeof (DeviceOrientationEvent as any).requestPermission === 'function') {
      try {
        // Start whatever the answer is: without tilt, the player can still
        // steer by touch or keyboard
        const permission = await (DeviceOrientationEvent as any).requestPermission();
        if (permission !== 'granted') setShowTouchHint(true);
      } catch {
        setShowTouchHint(true);
      }
    }
    resetBall(true);
    setGameState('countdown');
    setCountdown(3);
  };

  useEffect(() => {
    if (gameState !== 'countdown') return;
    const timer = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          setGameState('playing');
          return 0;
        }
        return prev - 1;
      });
    }, 800);
    return () => clearInterval(timer);
  }, [gameState]);

  useEffect(() => {
    if (gameState !== 'playing' || !showTouchHint) return;
    const timer = setTimeout(() => setShowTouchHint(false), 4000);
    return () => clearTimeout(timer);
  }, [gameState, showTouchHint]);

  useEffect(() => {
    const keys = { left: false, right: false };
    const handleOrientation = (e: DeviceOrientationEvent) => {
      // A held key or touch wins over tilt
      if (e.gamma !== null && !keys.left && !keys.right) {
        tiltRef.current = Math.max(-1, Math.min(1, e.gamma / 30));
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = false;
    };
    const tick = setInterval(() => {
      if (keys.left && !keys.right) tiltRef.current = Math.max(-1, tiltRef.current - 0.08);
      else if (keys.right && !keys.left) tiltRef.current = Math.min(1, tiltRef.current + 0.08);
      else tiltRef.current = tiltRef.current * 0.85;
    }, 16);

    // Hold the left or right half of the play area to steer
    const playArea = playAreaRef.current;
    let steeringPointer: number | null = null;
    const steer = (e: PointerEvent) => {
      if (!playArea) return;
      const rect = playArea.getBoundingClientRect();
      keys.left = e.clientX < rect.left + rect.width / 2;
      keys.right = !keys.left;
    };
    const onPointerDown = (e: PointerEvent) => {
      steeringPointer = e.pointerId;
      steer(e);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerId === steeringPointer) steer(e);
    };
    const onPointerEnd = (e: PointerEvent) => {
      if (e.pointerId !== steeringPointer) return;
      steeringPointer = null;
      keys.left = false;
      keys.right = false;
    };

    window.addEventListener('deviceorientation', handleOrientation);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    playArea?.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
    return () => {
      window.removeEventListener('deviceorientation', handleOrientation);
      playArea?.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      clearInterval(tick);
    };
  }, []);

  useEffect(() => {
    if (gameState !== 'playing') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    let frameId: number;
    const stepsDue = createFixedStep();

    // One 60th of a second of play. Returns false once the game is over.
    const step = (): boolean => {
      const b = ballRef.current;
      const currentSpeed = slowmoActiveRef.current ? 0.5 : gameSpeedRef.current;

      b.trail.unshift({ x: b.x, y: b.y });
      if (b.trail.length > 10) b.trail.pop();

      const tiltValue = tiltRef.current;
      const smoothTilt = Math.sign(tiltValue) * Math.pow(Math.abs(tiltValue), 1.6);
      b.vx = smoothTilt * 7 * (slowmoActiveRef.current ? 1.2 : 1);

      b.vy += GRAVITY * currentSpeed;
      b.x += b.vx * currentSpeed;
      b.y += b.vy * currentSpeed;

      if (b.x < 0) b.x = CANVAS_WIDTH;
      if (b.x > CANVAS_WIDTH) b.x = 0;

      platformsRef.current.forEach(p => {
        if (p.type === 'breakable' && p.isBroken) return;

        if (
          b.vy > 0 &&
          b.y + BALL_RADIUS > p.y &&
          b.y + BALL_RADIUS < p.y + PLATFORM_HEIGHT + 10 &&
          b.x > p.x - 10 &&
          b.x < p.x + PLATFORM_WIDTH + 10
        ) {
          b.vy = p.type === 'spring' ? SPRING_JUMP_FORCE : JUMP_FORCE;
          if (p.type === 'breakable') p.isBroken = true;

          if (p.type === 'spring') {
            audioManager.play('uy_spring', 0.6);
          } else {
            audioManager.play('uy_bounce', 0.35);
          }

          comboRef.current += 1;
          comboTimerRef.current = 120;
          setCombo(comboRef.current);
        }

        if (p.type === 'moving' && p.vx) {
          p.x += p.vx * currentSpeed;
          if (p.x < 0 || p.x > CANVAS_WIDTH - PLATFORM_WIDTH) p.vx = -p.vx;
        }
      });

      if (comboTimerRef.current > 0) {
        comboTimerRef.current -= 1;
        if (comboTimerRef.current === 0) {
          comboRef.current = 0;
          setCombo(0);
        }
      }

      if (magnetActiveRef.current) {
        powerUpsRef.current.forEach(pu => {
          if (!pu.collected) {
            const dx = b.x - pu.x;
            const dy = b.y - pu.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < 150) {
              pu.x += dx * 0.05;
              pu.y += dy * 0.05;
            }
          }
        });
      }

      powerUpsRef.current.forEach(pu => {
        if (!pu.collected) {
          const dx = b.x - pu.x;
          const dy = b.y - pu.y;
          if (Math.sqrt(dx * dx + dy * dy) < 20) {
            pu.collected = true;
            if (pu.type === 'shield') {
              shieldActiveRef.current = true;
              shieldTimerRef.current = 600;
              audioManager.play('uy_shield', 0.6);
            } else if (pu.type === 'magnet') {
              magnetActiveRef.current = true;
              magnetTimerRef.current = 450;
              audioManager.play('uy_powerup', 0.5);
            } else if (pu.type === 'slowmo') {
              slowmoActiveRef.current = true;
              slowmoTimerRef.current = 300;
              audioManager.play('uy_powerup', 0.5);
            }
          }
        }
      });

      if (shieldTimerRef.current > 0) { shieldTimerRef.current -= 1; if (shieldTimerRef.current === 0) shieldActiveRef.current = false; }
      if (magnetTimerRef.current > 0) { magnetTimerRef.current -= 1; if (magnetTimerRef.current === 0) magnetActiveRef.current = false; }
      if (slowmoTimerRef.current > 0) { slowmoTimerRef.current -= 1; if (slowmoTimerRef.current === 0) slowmoActiveRef.current = false; }

      hudFrameRef.current++;
      if (hudFrameRef.current % 10 === 0) {
        setActiveEffects({
          shield: shieldTimerRef.current,
          magnet: magnetTimerRef.current,
          slowmo: slowmoTimerRef.current,
        });
      }

      if (b.y < 250) {
        const offset = 250 - b.y;
        b.y = 250;
        platformsRef.current.forEach(p => { p.y += offset; });
        powerUpsRef.current.forEach(p => { p.y += offset; });
        starsRef.current.forEach(s => {
          s.y += offset * 0.3;
          if (s.y > CANVAS_HEIGHT) s.y -= CANVAS_HEIGHT;
        });

        const comboMultiplier = 1 + comboRef.current * 0.1;
        // Keep the fractions: most frames climb less than a metre, and rounding
        // each one down used to lose nearly all of a slow climb
        exactScoreRef.current += (offset / 10) * comboMultiplier;
        scoreRef.current = Math.min(MAX_SCORE, Math.floor(exactScoreRef.current));
        setScore(scoreRef.current);
      }

      platformsRef.current = platformsRef.current.filter(p => p.y < CANVAS_HEIGHT + 50);
      powerUpsRef.current = powerUpsRef.current.filter(p => p.y < CANVAS_HEIGHT + 50 && !p.collected);

      const diff = getCurrentDifficulty();
      gameSpeedRef.current = diff.speed;

      while (platformsRef.current.length < 10) {
        const topY = platformsRef.current[0]?.y || 0;
        const newPlatform = generatePlatform(topY - diff.platformGap);
        platformsRef.current.unshift(newPlatform);
        const newPowerUp = generatePowerUp(topY - diff.platformGap);
        if (newPowerUp) powerUpsRef.current.unshift(newPowerUp);
      }

      if (b.y > CANVAS_HEIGHT + 50) {
        if (shieldActiveRef.current) {
          shieldActiveRef.current = false;
          shieldTimerRef.current = 0;
          b.vy = SPRING_JUMP_FORCE * 1.5;
          b.y = CANVAS_HEIGHT - 100;
        } else {
          livesRef.current -= 1;
          setDisplayLives(livesRef.current);
          comboRef.current = 0;
          setCombo(0);
          audioManager.play('uy_life_lost', 0.6);
          if (livesRef.current <= 0) {
            triggerGameOver();
            return false;
          } else {
            resetBall();
          }
        }
      }
      return true;
    };

    const draw = () => {
      const b = ballRef.current;

      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

      starsRef.current.forEach(star => {
        ctx.fillStyle = `rgba(255,255,255,${star.brightness})`;
        ctx.fillRect(star.x, star.y, star.size, star.size);
      });

      platformsRef.current.forEach(p => {
        if (p.type === 'breakable' && p.isBroken) return;

        ctx.shadowBlur = 10;
        if (p.type === 'spring')         { ctx.fillStyle = '#FFD700'; ctx.shadowColor = '#FFD700'; }
        else if (p.type === 'breakable') { ctx.fillStyle = '#FF4444'; ctx.shadowColor = '#FF4444'; }
        else if (p.type === 'moving')    { ctx.fillStyle = '#FF69B4'; ctx.shadowColor = '#FF69B4'; }
        else                             { ctx.fillStyle = '#0ff';    ctx.shadowColor = '#0ff'; }

        ctx.fillRect(p.x, p.y, PLATFORM_WIDTH, PLATFORM_HEIGHT);
        ctx.shadowBlur = 0;
      });

      powerUpsRef.current.forEach(pu => {
        if (pu.collected) return;
        ctx.shadowBlur = 15;
        ctx.font = '24px monospace';

        if (pu.type === 'shield')      { ctx.fillStyle = '#00FFFF'; ctx.shadowColor = '#00FFFF'; ctx.fillText('💠', pu.x - 12, pu.y + 8); }
        else if (pu.type === 'magnet') { ctx.fillStyle = '#FF00FF'; ctx.shadowColor = '#FF00FF'; ctx.fillText('🧲', pu.x - 12, pu.y + 8); }
        else if (pu.type === 'slowmo') { ctx.fillStyle = '#FFFF00'; ctx.shadowColor = '#FFFF00'; ctx.fillText('⏳', pu.x - 12, pu.y + 8); }

        ctx.shadowBlur = 0;
      });

      b.trail.forEach((pos, i) => {
        const alpha = (1 - i / b.trail.length) * 0.5;
        ctx.fillStyle = `rgba(0,255,255,${alpha})`;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, BALL_RADIUS * (1 - i / b.trail.length), 0, Math.PI * 2);
        ctx.fill();
      });

      if (shieldActiveRef.current) {
        ctx.strokeStyle = '#00FFFF';
        ctx.lineWidth = 3;
        ctx.shadowBlur = 20;
        ctx.shadowColor = '#00FFFF';
        ctx.beginPath();
        ctx.arc(b.x, b.y, BALL_RADIUS + 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      ctx.fillStyle = '#0ff';
      ctx.shadowBlur = 15;
      ctx.shadowColor = '#0ff';
      ctx.beginPath();
      ctx.arc(b.x, b.y, BALL_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    };

    const loop = (now: number) => {
      const steps = stepsDue(now);
      for (let i = 0; i < steps; i++) {
        if (!step()) return;
      }
      if (steps > 0) draw();
      frameId = requestAnimationFrame(loop);
    };

    frameId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frameId);
  }, [gameState]);

  const shieldPct = activeEffects.shield / 600;
  const magnetPct = activeEffects.magnet / 450;
  const slowmoPct = activeEffects.slowmo / 300;

  return (
    <div className="flex flex-col h-full bg-black items-center font-mono touch-none overflow-hidden">

      {/* HUD */}
      <div className="w-full max-w-[400px] px-4 pt-3 pb-2 border-b border-cyan-900/50 bg-black flex-shrink-0">
        <div className="flex justify-between items-center mb-2">
          <span className="font-bold text-cyan-400">
            ALT: <span style={{ textShadow: '0 0 8px #00ffff' }}>{score}m</span>
          </span>
          {combo > 1 && (
            <span className="font-bold text-yellow-400 animate-pulse" style={{ textShadow: '0 0 8px #fbbf24' }}>
              COMBO ×{combo}
            </span>
          )}
          <div className="flex gap-1">
            {Array.from({ length: 3 }).map((_, i) => (
              <span key={i} className={i < displayLives ? 'opacity-100' : 'opacity-20'}>❤️</span>
            ))}
          </div>
        </div>

        {(shieldPct > 0 || magnetPct > 0 || slowmoPct > 0) && (
          <div className="flex gap-3 items-center">
            {shieldPct > 0 && (
              <div className="flex items-center gap-1 flex-1">
                <span className="text-xs">💠</span>
                <div className="flex-1 h-1.5 bg-black border border-cyan-400/30 rounded-full overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-100" style={{ width: `${shieldPct * 100}%`, background: '#00ffff', boxShadow: '0 0 6px #00ffff' }} />
                </div>
              </div>
            )}
            {magnetPct > 0 && (
              <div className="flex items-center gap-1 flex-1">
                <span className="text-xs">🧲</span>
                <div className="flex-1 h-1.5 bg-black border border-fuchsia-400/30 rounded-full overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-100" style={{ width: `${magnetPct * 100}%`, background: '#FF00FF', boxShadow: '0 0 6px #FF00FF' }} />
                </div>
              </div>
            )}
            {slowmoPct > 0 && (
              <div className="flex items-center gap-1 flex-1">
                <span className="text-xs">⏳</span>
                <div className="flex-1 h-1.5 bg-black border border-yellow-400/30 rounded-full overflow-hidden">
                  <div className="h-full rounded-full transition-all duration-100" style={{ width: `${slowmoPct * 100}%`, background: '#FFFF00', boxShadow: '0 0 6px #FFFF00' }} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Canvas container — scales to fill remaining height */}
      <div ref={playAreaRef} className="relative flex-1 flex items-center justify-center min-h-0 w-full select-none">
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          className="border-2 border-cyan-500/30 rounded-lg shadow-[0_0_20px_rgba(0,255,255,0.1)]"
          style={{
            maxHeight: '100%',
            maxWidth: '100%',
            height: 'auto',
            width: 'auto',
          }}
        />

        {/* Idle */}
        {gameState === 'idle' && (
          <div className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center gap-6 p-8">
            <div className="text-center">
              <h1
                className="text-5xl font-black text-cyan-400 mb-1 tracking-tighter uppercase"
                style={{ textShadow: '0 0 30px #00ffff, 0 0 60px rgba(0,255,255,0.4)' }}
              >
                Bounce
              </h1>
              <div className="w-16 h-0.5 bg-cyan-400 mx-auto mb-4" style={{ boxShadow: '0 0 8px #00ffff' }} />
              <p className="text-white/70 text-xs font-bold uppercase tracking-widest leading-relaxed">
                Tilt, hold left or right, or use ← →<br />Climb forever · Don't fall
              </p>
            </div>

            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
              {[
                { color: '#0ff',    label: 'Normal' },
                { color: '#FFD700', label: 'Spring — mega bounce' },
                { color: '#FF4444', label: 'Breakable — one jump' },
                { color: '#FF69B4', label: 'Moving — stay sharp' },
              ].map(({ color, label }) => (
                <div key={label} className="flex items-center gap-2">
                  <div className="w-6 h-2 rounded-sm flex-shrink-0" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
                  <span className="text-white/70">{label}</span>
                </div>
              ))}
            </div>

            <button
              onClick={() => { audioManager.initialize(); startSequence(); }}
              className="px-12 py-4 border-2 border-cyan-400 text-cyan-400 hover:bg-cyan-400 hover:text-black font-bold transition-all rounded-full uppercase tracking-widest text-sm active:scale-95"
              style={{ boxShadow: '0 0 20px rgba(0,255,255,0.3)' }}
            >
              Initialize
            </button>
          </div>
        )}

        {(gameState === 'countdown' || gameState === 'playing') && showTouchHint && (
          <div className="absolute inset-x-0 top-1/4 z-10 flex justify-center px-4 pointer-events-none">
            <p
              className="px-4 py-3 bg-black/80 border-2 border-cyan-400 rounded-lg text-cyan-300 text-sm font-bold text-center"
              style={{ boxShadow: '0 0 20px rgba(0,255,255,0.4)' }}
            >
              Hold left or right to steer
            </p>
          </div>
        )}

        {/* Countdown */}
        {gameState === 'countdown' && (
          <div className="absolute inset-0 flex items-center justify-center">
            <span
              className="text-9xl font-black text-white animate-ping"
              style={{ textShadow: '0 0 40px #00ffff' }}
            >
              {countdown}
            </span>
          </div>
        )}

        {/* Game over */}
        {gameState === 'gameOver' && (
          <div className="absolute inset-0 bg-black/90 flex flex-col items-center justify-center gap-4">
            <h2
              className="text-5xl font-black text-red-400 uppercase"
              style={{ textShadow: '0 0 30px #ef4444' }}
            >
              Crashed
            </h2>
            <p className="text-white/70 font-bold uppercase tracking-widest text-sm">
              Final altitude: <span className="text-cyan-400">{score}m</span>
            </p>
            <p className="text-white/70 text-xs mt-2">Returning to playlist…</p>
          </div>
        )}
      </div>
    </div>
  );
});

export default Bounce;
