import type { DmSupportStatus } from '@/hooks/use-dm-support';

export type ChatComposerGateStatus =
  | 'checking'
  | 'unsupported'
  | 'proximity_identity_changed'
  | 'group_read_only'
  | null;

export function resolveChatComposerGate({
  isProximity,
  proximityHistoryReadOnly,
  isGroup,
  groupReadOnly,
  dmStatus,
}: {
  isProximity: boolean;
  proximityHistoryReadOnly: boolean;
  isGroup: boolean;
  groupReadOnly: boolean;
  dmStatus: DmSupportStatus;
}): ChatComposerGateStatus {
  if (isProximity) return proximityHistoryReadOnly ? 'proximity_identity_changed' : null;
  if (isGroup) return groupReadOnly ? 'group_read_only' : null;
  return dmStatus === 'checking' || dmStatus === 'unsupported' ? dmStatus : null;
}
