import type { LevelSave } from '../lib/saveLevel';

// Finished levels that couldn't be saved yet, waiting to be tried again

const QUEUE_KEY = 'rowdy_queue';
const MAX_RETRIES = 10;

export interface QueuedSubmission extends LevelSave {
  id: string;
  timestamp: number;
  retryCount: number;
}

export function getQueue(): QueuedSubmission[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as QueuedSubmission[];
  } catch {
    return [];
  }
}

function writeQueue(queue: QueuedSubmission[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // localStorage full or unavailable - silent fail
  }
}

export function addToQueue(save: LevelSave): void {
  writeQueue([...getQueue(), {
    ...save,
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    timestamp: Date.now(),
    retryCount: 0,
  }]);
}

export function removeFromQueue(id: string): void {
  writeQueue(getQueue().filter(s => s.id !== id));
}

/** Keeps what's still unsaved for another try, or gives up after too many */
export function keepForRetry(id: string, left: LevelSave): void {
  writeQueue(getQueue()
    .map(s => (s.id === id ? { ...s, ...left, retryCount: s.retryCount + 1 } : s))
    .filter(s => s.retryCount < MAX_RETRIES));
}
