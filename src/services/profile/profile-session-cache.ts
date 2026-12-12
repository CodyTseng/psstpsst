import type { profiles } from '@/db/schema';
import { isNewerEvent } from '@/lib/nostr/event-version';

export type ProfileRow = typeof profiles.$inferSelect;

const profileCache = new Map<string, ProfileRow>();

export function getSessionCachedProfile(pubkey: string): ProfileRow | null {
  return profileCache.get(pubkey) ?? null;
}

function isOlderProfile(profile: ProfileRow, current: ProfileRow): boolean {
  if (profile.rawEvent && current.rawEvent && profile.rawEvent.id !== current.rawEvent.id) {
    return !isNewerEvent(profile.rawEvent, current.rawEvent);
  }
  if (Boolean(profile.rawEvent) !== Boolean(current.rawEvent)) {
    return Boolean(current.rawEvent);
  }
  return profile.fetchedAt < current.fetchedAt;
}

export function cacheSessionProfile(profile: ProfileRow): ProfileRow {
  const current = getSessionCachedProfile(profile.pubkey);
  if (current && isOlderProfile(profile, current)) return current;
  profileCache.set(profile.pubkey, profile);
  return profile;
}
