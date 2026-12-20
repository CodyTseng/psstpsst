import type { ProfileMetadataInput } from '@/services/profile/profile.service';

export type ProfileFields = { name: string; nip05: string; lightningAddress: string };

// A background refresh may replace the live row during editing. Only merge
// fields changed since the editor opened into the latest stored event.
export function changedProfileFields(
  initial: ProfileFields,
  draft: ProfileFields,
): ProfileMetadataInput {
  const changes: ProfileMetadataInput = {};
  if (draft.name.trim() !== initial.name.trim()) changes.name = draft.name.trim();
  if (draft.nip05.trim() !== initial.nip05.trim()) changes.nip05 = draft.nip05.trim();
  if (draft.lightningAddress.trim() !== initial.lightningAddress.trim()) {
    changes.lud16 = draft.lightningAddress.trim();
    changes.lud06 = '';
  }
  return changes;
}
