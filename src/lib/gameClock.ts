/**
 * The clock games run on. It has the browser's own timer names, so a game
 * imports what it uses from here and everything it does stops while the menu
 * is open, then carries on from the same moment.
 *
 * Use window.setTimeout for the few things that must not stop (network
 * timeouts, for example).
 */
import { useSyncExternalStore } from 'react';

type Callback = () => void;

interface Timer {
  callback: Callback;
  /** Time left when it was last started */
  remaining: number;
  startedAt: number;
  /** Set for intervals */
  every: number | null;
  nativeId: number | null;
}

interface Frame {
  callback: FrameRequestCallback;
  nativeId: number | null;
}

let paused = false;
let pausedAt = 0;
let pausedTotal = 0;
let nextId = 1;
const timers = new Map<number, Timer>();
const frames = new Map<number, Frame>();
const listeners = new Set<Callback>();

/** performance.now(), minus time spent paused */
export const gamePerfNow = () => (paused ? pausedAt : performance.now()) - pausedTotal;

/** Date.now(), minus time spent paused */
export const gameNow = () => performance.timeOrigin + gamePerfNow();

function startTimer(id: number, timer: Timer) {
  timer.startedAt = performance.now();
  timer.nativeId = window.setTimeout(() => {
    if (timer.every === null) {
      timers.delete(id);
    } else {
      timer.remaining = timer.every;
      startTimer(id, timer);
    }
    timer.callback();
  }, timer.remaining);
}

function addTimer(callback: Callback, delay: number, every: number | null): number {
  const id = nextId++;
  const timer: Timer = { callback, remaining: Math.max(0, delay), startedAt: 0, every, nativeId: null };
  timers.set(id, timer);
  if (!paused) startTimer(id, timer);
  return id;
}

export const setTimeout = (callback: Callback, delay = 0): number => addTimer(callback, delay, null);
export const setInterval = (callback: Callback, delay = 0): number => addTimer(callback, delay, delay);

export function clearTimeout(id?: number | null): void {
  if (id == null) return;
  const timer = timers.get(id);
  if (!timer) return;
  if (timer.nativeId !== null) window.clearTimeout(timer.nativeId);
  timers.delete(id);
}
export const clearInterval = clearTimeout;

function startFrame(id: number, frame: Frame) {
  frame.nativeId = window.requestAnimationFrame(now => {
    frames.delete(id);
    frame.callback(now - pausedTotal);
  });
}

export function requestAnimationFrame(callback: FrameRequestCallback): number {
  const id = nextId++;
  const frame: Frame = { callback, nativeId: null };
  frames.set(id, frame);
  if (!paused) startFrame(id, frame);
  return id;
}

export function cancelAnimationFrame(id?: number | null): void {
  if (id == null) return;
  const frame = frames.get(id);
  if (!frame) return;
  if (frame.nativeId !== null) window.cancelAnimationFrame(frame.nativeId);
  frames.delete(id);
}

export const isGamePaused = () => paused;

export function setGamePaused(next: boolean): void {
  if (next === paused) return;
  const now = performance.now();

  if (next) {
    pausedAt = now;
    paused = true;
    timers.forEach(timer => {
      if (timer.nativeId !== null) window.clearTimeout(timer.nativeId);
      timer.nativeId = null;
      timer.remaining = Math.max(0, timer.remaining - (now - timer.startedAt));
    });
    frames.forEach(frame => {
      if (frame.nativeId !== null) window.cancelAnimationFrame(frame.nativeId);
      frame.nativeId = null;
    });
  } else {
    pausedTotal += now - pausedAt;
    paused = false;
    timers.forEach((timer, id) => startTimer(id, timer));
    frames.forEach((frame, id) => startFrame(id, frame));
  }

  listeners.forEach(listener => listener());
}

const subscribe = (listener: Callback) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useGamePaused = () => useSyncExternalStore(subscribe, isGamePaused);
