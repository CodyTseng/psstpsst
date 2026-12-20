import { DangerCircle } from '@solar-icons/react-native/category/ui/Bold/DangerCircle';
import { ActivityIndicator, View } from 'react-native';

import { AppText } from '@/components/common/AppText';
import { VerificationBadge } from '@/components/common/VerificationBadge';
import { useNip05Verification } from '@/hooks/use-nip05-verification';
import { spacing, useThemeColors, type FontWeight } from '@/theme';

type Props = {
  nip05: string;
  pubkey: string;
  weight?: FontWeight;
  nameTone?: 'default' | 'muted';
};

const BADGE_SIZE = 14;
// React Native's small indicator is 20 units on all three runtimes.
const SPINNER_SCALE = BADGE_SIZE / 20;

/**
 * Renders a NIP-05 identifier with a verification badge: it resolves
 * `domain/.well-known/nostr.json?name=…` and checks the returned pubkey matches
 * the profile's. The spinner, check and warning share one fixed slot.
 */
export function Nip05Label({ nip05, pubkey, weight, nameTone = 'muted' }: Props) {
  const c = useThemeColors();
  const verified = useNip05Verification(nip05, pubkey);

  // Display as `@local ⟨badge⟩ domain` — the badge stands in for the inner `@`.
  // Only a verified domain takes the accent colour.
  // `_@domain` (no meaningful local part) shows just `⟨badge⟩ domain`.
  const at = nip05.indexOf('@');
  const local = at >= 0 ? nip05.slice(0, at) : '';
  const domain = at >= 0 ? nip05.slice(at + 1) : nip05;
  const showLocal = !!local && local !== '_';

  const domainColor = verified ? c.accent : c.textMuted;

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        flexShrink: 1,
        minWidth: 0,
      }}
    >
      {showLocal ? (
        <AppText
          variant="body"
          weight={weight}
          tone={nameTone}
          numberOfLines={1}
          ellipsizeMode="tail"
          style={{ flexShrink: 1, minWidth: 0 }}
        >
          @{local}
        </AppText>
      ) : null}
      <View
        style={{
          width: BADGE_SIZE,
          height: BADGE_SIZE,
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {verified === undefined ? (
          <ActivityIndicator
            size="small"
            color={c.textMuted}
            style={{ flexShrink: 0, transform: [{ scale: SPINNER_SCALE }] }}
          />
        ) : verified ? (
          <VerificationBadge size={BADGE_SIZE} />
        ) : (
          <DangerCircle size={BADGE_SIZE} color={c.warning} />
        )}
      </View>
      <AppText
        variant="body"
        weight={weight}
        numberOfLines={1}
        ellipsizeMode="tail"
        style={{ color: domainColor, flexShrink: 1, minWidth: 0 }}
      >
        {domain}
      </AppText>
    </View>
  );
}
