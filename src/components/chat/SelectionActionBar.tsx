import { Forward } from '@solar-icons/react-native/category/arrows-action/Linear/Forward';
import Trash2 from 'lucide-react-native/icons/trash-2';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppButton } from '@/components/common/AppButton';
import { ChromeBackdrop } from '@/components/common/ChromeBackdrop';
import { getComposerBottomInset } from '@/lib/layout/bottom-chrome';
import {
  bottomBarHeight,
  contentWidth,
  iconSize,
  spacing,
  uiDensity,
  useThemeColors,
} from '@/theme';
import { accentTextOnSurface } from '@/theme/accents';

const actionSlot = { flex: 1, minWidth: 0 };

type Props = {
  count: number;
  onForward: () => void;
  forwardDisabled?: boolean;
  onDelete?: () => void;
  deleteDisabled?: boolean;
};

/** Replaces the composer at its resting height while messages are selected. */
export function SelectionActionBar({
  count,
  onForward,
  onDelete,
  forwardDisabled = false,
  deleteDisabled = false,
}: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const insets = useSafeAreaInsets();
  const enabled = count > 0;
  const forwardLabel = t('chat.actions.forward');
  const deleteLabel = t('common.delete');
  const deleteColor = accentTextOnSurface(c.danger, c.dangerSoft);
  const safe = getComposerBottomInset(insets.bottom);

  return (
    <View style={{ marginTop: -(bottomBarHeight + safe), zIndex: 1 }}>
      <ChromeBackdrop
        scrollbarOcclusion="bottom"
        floatingFadeHeight={bottomBarHeight + safe - uiDensity.composerPaddingTop}
      />
      <View
        style={{
          minHeight: bottomBarHeight,
          paddingHorizontal: spacing.lg,
          paddingTop: uiDensity.composerPaddingTop,
          paddingBottom: uiDensity.composerPaddingBottom,
          flexDirection: 'row',
          alignSelf: 'center',
          width: '100%',
          maxWidth: contentWidth.focused,
          justifyContent: 'center',
          gap: spacing.sm,
        }}
      >
        <View style={onDelete ? actionSlot : { flexShrink: 1 }}>
          <AppButton
            variant="floating"
            size="sm"
            fullWidth
            fillHeight
            label={forwardLabel}
            accessibilityLabel={forwardLabel}
            iconLeft={<Forward size={iconSize.control} color={c.text} />}
            onPress={onForward}
            disabled={!enabled || forwardDisabled}
          />
        </View>
        {onDelete ? (
          <View style={actionSlot}>
            <AppButton
              variant="danger"
              tintedGlass
              size="sm"
              fillHeight
              label={deleteLabel}
              labelColor={deleteColor}
              accessibilityLabel={deleteLabel}
              iconLeft={<Trash2 size={iconSize.control} color={deleteColor} />}
              onPress={onDelete}
              disabled={!enabled || deleteDisabled}
            />
          </View>
        ) : null}
      </View>
      {/* Match ChatInput's resting bottom panel (the safe-area space). */}
      <View style={{ height: safe }} />
    </View>
  );
}
