import X from 'lucide-react-native/icons/x';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { type TextInput, View } from 'react-native';

import { FloatingIconButton } from '@/components/common/FloatingIconButton';
import { spacing, uiDensity, useThemeColors } from '@/theme';
import { SearchBar } from './SearchBar';

export function SearchDockRow({
  inputRef,
  query,
  onChangeText,
  placeholder,
  onSubmitEditing,
  onFocus,
  onClose,
}: {
  inputRef?: Ref<TextInput>;
  query: string;
  onChangeText: (query: string) => void;
  placeholder?: string;
  onSubmitEditing?: () => void;
  onFocus?: () => void;
  onClose?: () => void;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <SearchBar
          ref={inputRef}
          value={query}
          onChangeText={onChangeText}
          placeholder={placeholder}
          onSubmitEditing={onSubmitEditing}
          onFocus={onFocus}
          showClearButton={false}
        />
      </View>
      {onClose ? <SearchCloseButton onPress={onClose} /> : null}
    </View>
  );
}

function SearchCloseButton({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation();
  const c = useThemeColors();
  return (
    <FloatingIconButton
      size={uiDensity.searchBarHeight}
      variant="floating"
      icon={<X size={uiDensity.headerActionIconSize} color={c.text} />}
      accessibilityLabel={t('search.cancel')}
      onPress={onPress}
    />
  );
}
