import { Forward } from '@solar-icons/react-native/category/arrows-action/Linear/Forward';
import Trash2 from 'lucide-react-native/icons/trash-2';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/common/IconButton';
import { ChromeBackdrop } from '@/components/common/ChromeBackdrop';
import { getComposerBottomInset } from '@/lib/layout/bottom-chrome';
import { bottomBarHeight, spacing, uiDensity, useThemeColors } from '@/theme';

type Props = {
  count: number;
  onForward: () => void;
  forwardDisabled?: boolean;
  onDelete?: () => void;
  deleteDisabled?: boolean;
};

/** Replaces the composer at the same height while messages are selected. */
export function SelectionActionBar({ count, onForward, onDelete, forwardDisabled = false, deleteDisabled = false }: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const insets = useSafeAreaInsets();
  const enabled = count > 0;
  const safe = getComposerBottomInset(insets.bottom);

  return (
    <View style={{ marginTop: -(bottomBarHeight + safe), zIndex: 1 }}>
      <ChromeBackdrop scrollbarOcclusion="bottom" floatingFadeHeight={bottomBarHeight + safe - uiDensity.composerPaddingTop} />
      <View
        style={{
          minHeight: bottomBarHeight,
          paddingHorizontal: 16,
          paddingTop: uiDensity.composerPaddingTop,
          paddingBottom: uiDensity.composerPaddingBottom,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing['3xl'],
        }}
      >
        <IconButton
          variant="surface"
          size={uiDensity.composerActionSize}
          onPress={onForward}
          disabled={!enabled || forwardDisabled}
          accessibilityLabel={t('chat.actions.forward')}
          icon={<Forward size={22} color={c.text} />}
        />
        {onDelete ? (
          <IconButton
            variant="dangerSoft"
            size={uiDensity.composerActionSize}
            onPress={onDelete}
            disabled={!enabled || deleteDisabled}
            accessibilityLabel={t('common.delete')}
            icon={<Trash2 size={22} color={c.danger} />}
          />
        ) : null}
      </View>
      {/* Match ChatInput's resting bottom panel (the safe-area space). */}
      <View style={{ height: safe }} />
    </View>
  );
}
