import { VerifiedCheck as SolidBadgeCheck } from '@solar-icons/react-native/category/money/Bold/VerifiedCheck';
import { VerifiedCheck as BadgeCheck } from '@solar-icons/react-native/category/money/Linear/VerifiedCheck';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { AppText } from '@/components/common/AppText';
import { radius, spacing, useThemeColors } from '@/theme';

// Registered optical exception: 4px is too tight after the label while 8px
// makes this compact inline badge visibly tail-heavy.
const TRAILING_INSET = 6;
const BADGE_SIZE = 14;
const NOTE_BADGE_SIZE = 16;
// The backing covers the cutout and stays inside the Solar badge contour.
const NOTE_BADGE_BACKING_SIZE = NOTE_BADGE_SIZE / 2;

/**
 * The "this is genuinely you" marker for the current account. Use the bare
 * glyph next to the note-to-self title and the labelled pill elsewhere. **Anti-impersonation
 * is the whole point:** callers render it *only* when a pubkey equals the active
 * account's own key (a fact the app verifies), so a contact that copies your
 * name + avatar can never display it — their key differs.
 *
 * Sized to blend into a text line (caption + 2px vertical padding = 22px), like
 * `BlockedBadge`; pass `style` for placement.
 */
export function SelfBadge({ style, iconOnly = false }: { style?: ViewStyle; iconOnly?: boolean }) {
  const { t } = useTranslation();
  const c = useThemeColors();
  if (iconOnly) {
    return (
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={t('common.you')}
        style={[styles.noteBadge, style]}
      >
        <View style={[styles.noteBadgeBacking, { backgroundColor: c.accentForeground }]} />
        <SolidBadgeCheck size={NOTE_BADGE_SIZE} color={c.accent} style={StyleSheet.absoluteFill} />
      </View>
    );
  }
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
          gap: 4,
          paddingStart: spacing.xs,
          paddingEnd: TRAILING_INSET,
          paddingVertical: 2,
          borderRadius: radius.full,
          backgroundColor: c.accentSoft,
        },
        style,
      ]}
    >
      <BadgeCheck size={BADGE_SIZE} color={c.accent} />
      <AppText variant="caption" weight="semibold" style={{ color: c.accent }}>
        {t('common.you')}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  noteBadge: {
    width: NOTE_BADGE_SIZE,
    height: NOTE_BADGE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteBadgeBacking: {
    width: NOTE_BADGE_BACKING_SIZE,
    height: NOTE_BADGE_BACKING_SIZE,
  },
});
