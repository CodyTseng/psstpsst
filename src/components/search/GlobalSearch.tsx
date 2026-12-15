import { type ReactNode, type RefObject } from 'react';
import type { TextInput } from 'react-native';

import { GlobalSearchResults } from './GlobalSearchResults';
import { useTabSearchField } from '@/components/search/tab-search-state';
import { PageSearch } from './PageSearch';

export function GlobalSearch({
  accountPubkey,
  active,
  focused,
  bottomInset,
  inputRef,
  onActivate,
  onClose,
  children,
}: {
  accountPubkey: string;
  active: boolean;
  focused: boolean;
  bottomInset?: number;
  inputRef: RefObject<TextInput | null>;
  onActivate: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const [query, setQuery] = useTabSearchField('inboxQuery', '');
  if (!active && query !== '') setQuery('');
  return (
    <PageSearch
      active={active}
      focused={focused}
      tab
      bottomInset={bottomInset}
      inputRef={inputRef}
      onActivate={onActivate}
      onRefocus={onActivate}
      onClose={onClose}
      query={query}
      onChangeText={setQuery}
      renderResults={(footer, topClearance) =>
        query.trim() ? (
          <GlobalSearchResults
            accountPubkey={accountPubkey}
            query={query}
            footer={footer}
            topClearance={topClearance}
          />
        ) : null
      }
    >
      {children}
    </PageSearch>
  );
}
