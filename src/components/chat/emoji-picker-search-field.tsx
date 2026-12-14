import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, type TextInput, View } from 'react-native';

import { SearchDockRow } from '@/components/search/SearchDockRow';
import { useLanguageDirection } from '@/i18n/direction';
import { emojiPickerLayout } from '@/theme';

type Props = {
  value: string;
  onChangeText: (text: string) => void;
  content?: 'emoji' | 'sticker';
};

/** Share the search control while leaving selection and keyboard layout with the picker. */
export function EmojiPickerSearchField({ value, onChangeText, content = 'emoji' }: Props) {
  const { t } = useTranslation();
  const direction = useLanguageDirection();
  const input = useRef<TextInput>(null);
  const [searchActive, setSearchActive] = useState(false);

  function close() {
    onChangeText('');
    setSearchActive(false);
    input.current?.blur();
    Keyboard.dismiss();
  }

  return (
    <View style={{ direction, marginHorizontal: emojiPickerLayout.horizontalGutter }}>
      <SearchDockRow
        inputRef={input}
        query={value}
        onChangeText={onChangeText}
        placeholder={t(content === 'sticker' ? 'chat.emoji.search_stickers' : 'chat.emoji.search')}
        onFocus={() => setSearchActive(true)}
        onClose={searchActive || value.length > 0 ? close : undefined}
      />
    </View>
  );
}
