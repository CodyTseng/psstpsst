import { fetchCommandDeclarations } from '@/services/profile/command-discovery.service';
import { eq, inArray } from 'drizzle-orm';
import { useLiveQuery } from '@/db/use-live-query';
import { useEffect, useMemo } from 'react';

import { db } from '@/db/client';
import { profiles } from '@/db/schema';
import {
  fetchProfile,
  fetchProfiles,
  PROFILE_TTL_SECONDS,
} from '@/services/profile/profile.service';
import {
  cacheSessionProfile,
  getSessionCachedProfile,
  type ProfileRow,
} from '@/services/profile/profile-session-cache';

export { getSessionCachedProfile };

export function useLocalProfile(pubkey: string | null | undefined, liveDataEnabled = true) {
  const safePubkey = pubkey ?? '__none__';
  const queryEnabled = liveDataEnabled && !!pubkey;
  const query = useLiveQuery(
    db.select().from(profiles).where(eq(profiles.pubkey, safePubkey)).limit(1),
    [safePubkey, queryEnabled],
    { enabled: queryEnabled },
  );
  // When the pubkey changes, useLiveQuery can retain the previous rows until
  // the new query resolves. Only display and cache a row for the requested key.
  const liveRow = query.data?.[0] ?? null;
  const live = liveRow && liveRow.pubkey === safePubkey ? liveRow : null;

  // First frame: the live query hasn't resolved yet, so fall back to the warm
  // session cache instead of null — that's what stops
  // a known person's name from flashing through the npub fallback on entry.
  const profile = useMemo(() => {
    if (live) return cacheSessionProfile(live);
    return pubkey ? getSessionCachedProfile(safePubkey) : null;
  }, [live, pubkey, safePubkey]);

  // A cold cache is not a profile miss. Avoid redundant TTL and command
  // lookups for every inbox row while its local subscription is starting.
  const pendingLocalRead = !profile && !query.isResolved && !query.error;
  return { profile, pendingLocalRead };
}

export function useProfile(
  pubkey: string | null | undefined,
  liveDataEnabled = true,
): ProfileRow | null {
  const { profile, pendingLocalRead } = useLocalProfile(pubkey, liveDataEnabled);
  useEffect(() => {
    if (!pubkey || !liveDataEnabled || pendingLocalRead) return;
    // A warm profile can predate command support. Discovery owns its own equal
    // TTL gate, so mounting this same profile lifecycle still checks commands.
    void fetchCommandDeclarations([pubkey]).catch(() => {});
    const now = Math.floor(Date.now() / 1000);
    const stale = !profile || now - profile.fetchedAt > PROFILE_TTL_SECONDS;
    if (stale) {
      void fetchProfile(pubkey).catch(() => {
        // The cached profile remains usable; a later render retries stale data.
      });
    }
  }, [pubkey, profile, liveDataEnabled, pendingLocalRead]);

  return profile;
}

/**
 * Bulk-load profiles for a set of pubkeys. Returns a map and triggers a
 * single batched REQ for any missing or stale entries.
 */
export function useProfilesMap(
  pubkeys: string[],
  liveDataEnabled = true,
): Record<string, ProfileRow> {
  const uniqueKey = useMemo(() => Array.from(new Set(pubkeys)).sort().join(','), [pubkeys]);
  const uniquePubkeys = useMemo(() => (uniqueKey ? uniqueKey.split(',') : []), [uniqueKey]);
  const queryEnabled = liveDataEnabled && uniquePubkeys.length > 0;

  const { data } = useLiveQuery(
    uniquePubkeys.length > 0
      ? db.select().from(profiles).where(inArray(profiles.pubkey, uniquePubkeys))
      : db.select().from(profiles).where(eq(profiles.pubkey, '__none__')),
    [uniqueKey, queryEnabled],
    { enabled: queryEnabled },
  );

  const map = useMemo(() => {
    const m: Record<string, ProfileRow> = {};
    // Warm from memory only. Render must never depend on a synchronous database
    // round trip.
    for (const pk of uniquePubkeys) {
      const cached = getSessionCachedProfile(pk);
      if (cached) m[pk] = cached;
    }
    // Reconcile live results with profiles already read during startup.
    for (const p of data ?? []) {
      m[p.pubkey] = cacheSessionProfile(p);
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, uniqueKey]);

  useEffect(() => {
    if (uniquePubkeys.length === 0 || !liveDataEnabled) return;
    void fetchCommandDeclarations(uniquePubkeys).catch(() => {});
    const now = Math.floor(Date.now() / 1000);
    const stalePubkeys = uniquePubkeys.filter((pk) => {
      const p = map[pk];
      return !p || now - p.fetchedAt > PROFILE_TTL_SECONDS;
    });
    if (stalePubkeys.length === 0) return;
    void fetchProfiles(stalePubkeys).catch(() => {
      // Profile refresh is best-effort; existing cached rows stay visible.
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniqueKey, liveDataEnabled]);

  return map;
}
