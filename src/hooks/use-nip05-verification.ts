import { useEffect, useSyncExternalStore } from 'react';

import { queryNip05Profile } from '@/lib/nostr/nip05';

const MAX_VERIFICATIONS = 512;
const cache = new Map<string, boolean>();
const pending = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Keep the original case. An uppercase local part must fail independently.
export function refreshNip05Verification(nip05: string, pubkey: string): Promise<void> {
  const key = `${nip05}|${pubkey}`;
  const active = pending.get(key);
  if (active) return active;

  const task = (async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let verified = false;
    try {
      const result = await Promise.race([
        queryNip05Profile(nip05),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), 10_000);
        }),
      ]);
      verified = result?.pubkey === pubkey.toLowerCase();
    } catch {
      // Failed verification must not leave a previously verified badge visible.
    } finally {
      clearTimeout(timer);
    }
    cache.delete(key);
    if (cache.size >= MAX_VERIFICATIONS) cache.delete(cache.keys().next().value!);
    cache.set(key, verified);
    for (const notify of listeners) notify();
  })().finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}

export function useNip05Verification(nip05: string, pubkey: string) {
  const read = () => cache.get(`${nip05}|${pubkey}`);
  const verified = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    if (verified === undefined) void refreshNip05Verification(nip05, pubkey);
  }, [nip05, pubkey, verified]);
  return verified;
}
