import { schnorr } from '@noble/curves/secp256k1.js';
import type { Event } from 'nostr-tools';

import { isNewerEvent } from '@/lib/nostr/event-version';
import { KIND_ENCRYPTION_KEY_ANNOUNCEMENT } from '../crypto/nip17-gift-wrap';

/** The relay verifies the identity signature. The first n tag must also
 * encode a usable x-only public key before it can supersede another key. */
export function isValidKeyAnnouncement(event: Event): boolean {
  if (
    event.kind !== KIND_ENCRYPTION_KEY_ANNOUNCEMENT ||
    !Number.isSafeInteger(event.created_at) ||
    event.created_at <= 0
  )
    return false;
  const key = event.tags.find((tag) => tag[0] === 'n')?.[1];
  if (!key || !/^[0-9a-f]{64}$/.test(key)) return false;
  try {
    schnorr.utils.lift_x(BigInt(`0x${key}`));
    return true;
  } catch {
    return false;
  }
}

export function latestKeyAnnouncement(pubkey: string, events: Event[]): Event | null {
  let best: Event | null = null;
  for (const event of events) {
    if (event.pubkey !== pubkey || (best && !isNewerEvent(event, best))) continue;
    if (isValidKeyAnnouncement(event)) best = event;
  }
  return best;
}
