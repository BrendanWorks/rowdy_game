import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { getQueue, keepForRetry, removeFromQueue } from '../utils/submissionQueue';
import { saveLevel } from '../lib/saveLevel';
import { supabase } from '../lib/supabase';

interface OfflineContextValue {
  isOnline: boolean;
  isSyncing: boolean;
  queueCount: number;
  justSynced: boolean;
  syncNow: () => void;
}

const OfflineContext = createContext<OfflineContextValue>({
  isOnline: true,
  isSyncing: false,
  queueCount: 0,
  justSynced: false,
  syncNow: () => {},
});

export function useOffline(): OfflineContextValue {
  return useContext(OfflineContext);
}

/** Runs in one tab at a time, so two open tabs can't save the same score twice */
async function inOneTab(run: () => Promise<void>): Promise<void> {
  if (!navigator.locks) return run();
  await navigator.locks.request('rowdy-queue', { ifAvailable: true }, async lock => {
    if (lock) await run();
  });
}

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [isSyncing, setIsSyncing] = useState(false);
  const [queueCount, setQueueCount] = useState(() => getQueue().length);
  const [justSynced, setJustSynced] = useState(false);
  const syncLockRef = useRef(false);
  const justSyncedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshCount = useCallback(() => {
    setQueueCount(getQueue().length);
  }, []);

  const syncQueue = useCallback(async () => {
    refreshCount();
    if (syncLockRef.current || !navigator.onLine || getQueue().length === 0) return;
    syncLockRef.current = true;

    let syncedCount = 0;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      await inOneTab(async () => {
        // Only the player who earned a score can save it
        const items = getQueue().filter(item => item.userId === session?.user?.id);
        if (items.length === 0) return;
        setIsSyncing(true);
        for (const item of items) {
          const left = await saveLevel(item);
          if (left) {
            keepForRetry(item.id, left);
          } else {
            removeFromQueue(item.id);
            syncedCount++;
          }
        }
      });
    } catch {
      // still queued, so it's tried again later
    }

    setIsSyncing(false);
    syncLockRef.current = false;
    refreshCount();

    if (syncedCount > 0) {
      setJustSynced(true);
      if (justSyncedTimerRef.current) clearTimeout(justSyncedTimerRef.current);
      justSyncedTimerRef.current = setTimeout(() => setJustSynced(false), 3000);
    }
  }, [refreshCount]);

  // Scores left over from an earlier visit
  useEffect(() => { syncQueue(); }, [syncQueue]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      syncQueue();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncQueue]);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'rowdy_queue') {
        refreshCount();
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [refreshCount]);

  useEffect(() => {
    return () => {
      if (justSyncedTimerRef.current) clearTimeout(justSyncedTimerRef.current);
    };
  }, []);

  return (
    <OfflineContext.Provider value={{ isOnline, isSyncing, queueCount, justSynced, syncNow: syncQueue }}>
      {children}
    </OfflineContext.Provider>
  );
}
