import { memo } from 'react';
import { FlatList, View } from 'react-native';

import { EmojiPickerTabs } from './emoji-picker-tabs';
import { useUnicodeEmojiGrid } from './unicode-emoji-grid';

type Props = {
  bottomInset: number;
  onSelect: (emoji: string) => void;
  width: number;
};

export const UnicodeEmojiPickerPanel = memo(function UnicodeEmojiPickerPanel({
  bottomInset,
  onSelect,
  width,
}: Props) {
  const { tabs, jumpTo, listProps, listRef } = useUnicodeEmojiGrid({
    width,
    bottomInset,
    onSelect,
  });

  return (
    <View style={{ flex: 1 }}>
      <EmojiPickerTabs {...tabs} onSelectCategory={jumpTo} />
      <FlatList ref={listRef} {...listProps} showsVerticalScrollIndicator={false} bounces={false} />
    </View>
  );
});
