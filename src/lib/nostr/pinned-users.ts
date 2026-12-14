import { isValidGroupId, isValidMemberPubkey } from './group-messaging';

/** Private NIP-51 follow set carrying the account's pinned conversations. */
export const PINNED_D = 'psstpsst-pinned';

export type PinTag = ['p' | 'nearby' | 'h', string];

export function pinTag(row: {
  conversationKey: string;
  deliveryKind: 'relay' | 'proximity';
  groupId: string | null;
}): PinTag | null {
  if (row.groupId !== null) {
    return row.deliveryKind === 'relay' && isValidGroupId(row.groupId) ? ['h', row.groupId] : null;
  }
  if (!isValidMemberPubkey(row.conversationKey)) return null;
  return [row.deliveryKind === 'proximity' ? 'nearby' : 'p', row.conversationKey];
}

export function pinId([type, value]: PinTag): string {
  return `${type}:${value}`;
}

export function decodePins(tags: unknown): Map<string, PinTag> | null {
  if (!Array.isArray(tags)) return null;
  const pins = new Map<string, PinTag>();
  for (const tag of tags) {
    if (!Array.isArray(tag) || !tag.every((part) => typeof part === 'string')) return null;
    const [type, value] = tag;
    if (type !== 'p' && type !== 'nearby' && type !== 'h') continue;
    if (type === 'h' ? !isValidGroupId(value) : !isValidMemberPubkey(value)) return null;
    const pin: PinTag = [type, value];
    pins.set(pinId(pin), pin);
  }
  return pins;
}
