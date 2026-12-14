import { ForbiddenCircle as Ban } from '@solar-icons/react-native/category/ui/Linear/ForbiddenCircle';
import { UserPlusRounded as UserPlus } from '@solar-icons/react-native/category/users/Linear/UserPlusRounded';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { AppButton } from '@/components/common/AppButton';
import { contentWidth, iconSize, spacing, uiDensity, useThemeColors } from '@/theme';

export const contactPromptMinHeight = uiDensity.button.md.height + spacing.xs * 2;

type Props = {
  ref?: Ref<View>;
  /** Position above the timeline when rendered inside a conversation. */
  top?: number;
  onLayout?: (event: LayoutChangeEvent) => void;
  onAdd: () => void;
  onBlock: () => void;
};

/** Contact actions for a 1:1 thread whose counterparty is not saved yet. */
export function ChatContactPrompt({ ref, top, onLayout, onAdd, onBlock }: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();

  return (
    <View
      ref={ref}
      collapsable={false}
      onLayout={onLayout}
      style={top === undefined ? undefined : [styles.overlay, { top }]}
    >
      <View style={styles.row}>
        <View style={styles.action}>
          <AppButton
            label={t('chat.add_to_contacts')}
            labelVariant="caption"
            variant="primary"
            tintedGlass
            fillHeight
            iconLeft={<UserPlus size={iconSize.compact} color={c.accentForeground} />}
            onPress={onAdd}
          />
        </View>
        <View style={styles.action}>
          <AppButton
            label={t('chat.block')}
            labelVariant="caption"
            variant="danger"
            tintedGlass
            fillHeight
            iconLeft={<Ban size={iconSize.compact} color={c.danger} />}
            onPress={onBlock}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    start: 0,
    end: 0,
    zIndex: 1,
    pointerEvents: 'box-none',
  },
  row: {
    pointerEvents: 'box-none',
    flexDirection: 'row',
    alignSelf: 'center',
    width: '100%',
    maxWidth: contentWidth.focused,
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
  },
  action: {
    flex: 1,
    minWidth: 0,
  },
});
