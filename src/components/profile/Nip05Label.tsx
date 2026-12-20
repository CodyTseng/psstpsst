import { DangerCircle } from '@solar-icons/react-native/category/ui/Bold/DangerCircle';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { AppText } from '@/components/common/AppText';
import { VerificationBadge } from '@/components/common/VerificationBadge';
import { queryNip05Profile } from '@/lib/nostr/nip05';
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

/** Memoize results for the session so we verify each (nip05, pubkey) pair once. */
const cache = new Map<string, boolean>();

/**
 * Renders a NIP-05 identifier with a verification badge: it resolves
 * `domain/.well-known/nostr.json?name=…` and checks the returned pubkey matches
 * the profile's. The spinner, check and warning share one fixed slot.
 */
export function Nip05Label(props: Props) {
  // Uppercase local parts fail validation and must not share a cached result.
  const cacheKey = `${props.nip05}|${props.pubkey}`;
  // Reset verification before rendering a different identifier or account.
  return <Nip05LabelContent key={cacheKey} cacheKey={cacheKey} {...props} />;
}

function Nip05LabelContent({
  cacheKey,
  nip05,
  pubkey,
  weight,
  nameTone = 'muted',
}: Props & { cacheKey: string }) {
  const c = useThemeColors();
  const [verified, setVerified] = useState(() => cache.get(cacheKey));

  useEffect(() => {
    if (verified !== undefined) return;
    let active = true;
    void (async () => {
      let ok = false;
      try {
        const res = await queryNip05Profile(nip05);
        ok = res?.pubkey === pubkey.toLowerCase();
      } catch {
        ok = false;
      }
      cache.set(cacheKey, ok);
      if (active) setVerified(ok);
    })();
    return () => {
      active = false;
    };
  }, [cacheKey, nip05, pubkey, verified]);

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
