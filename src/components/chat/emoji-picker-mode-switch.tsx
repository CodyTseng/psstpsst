import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { useLanguageDirection } from '@/i18n/direction';
import { spacing, uiDensity, useSurfaceShadow } from '@/theme';

export type PickerMode = 'unicode' | 'custom';

export function emojiGridBottomInset(bottom: number) {
  return bottom + uiDensity.segmentedControlHeight + spacing.xl;
}

/** Keep the switch legible while emoji scroll behind it. */
export function EmojiPickerModeSwitch({
  mode,
  onChange,
  bottom,
}: {
  mode: PickerMode;
  onChange: (mode: PickerMode) => void;
  bottom: number;
}) {
  const { t } = useTranslation();
  const direction = useLanguageDirection();
  const surfaceShadow = useSurfaceShadow();
  return (
    <SegmentedControl
      compact
      overContent
      value={mode}
      options={[
        { value: 'unicode', label: t('chat.emoji.unicode') },
        { value: 'custom', label: t('chat.emoji.custom') },
      ]}
      onChange={onChange}
      style={{
        position: 'absolute',
        bottom,
        direction,
        ...surfaceShadow,
      }}
    />
  );
}
