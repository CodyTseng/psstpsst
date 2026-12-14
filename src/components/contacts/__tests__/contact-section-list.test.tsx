import { SectionList, View, VirtualizedList } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { ContactIndexRail } from '@/components/contacts/ContactIndexRail';
import { ContactSectionList } from '@/components/contacts/ContactSectionList';
import type { ContactEntry } from '@/hooks/use-contact-entries';
import { uiDensity } from '@/theme';

jest.mock('@/components/contacts/ContactIndexRail', () => ({ ContactIndexRail: () => null }));
jest.mock('@/components/conversation/ContactListItem', () => ({ ContactListItem: () => null }));
jest.mock('@/components/common/SectionLabel', () => ({ SectionLabel: () => null }));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue'; preference: 'light' }) => unknown) =>
    selector({ accent: 'blue', preference: 'light' }),
}));

it.each([0, 56])(
  'jumps to an unmeasured section below %d points of overlaid chrome',
  async (topInset) => {
    const entries: ContactEntry[] = ['A', 'B'].flatMap((section) =>
      Array.from({ length: 20 }, (_, i) => ({
        pubkey: `${section}-${i}`,
        displayName: `${section} ${i}`,
        secondaryName: null,
        picture: null,
        hasResolvedName: true,
        index: { section, family: 'latin' as const, sortKey: String(i) },
      })),
    );
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(() => {
        renderer = create(
          <ContactSectionList
            entries={entries}
            onSelect={() => {}}
            ListHeaderComponent={<View />}
            contentTopInset={topInset}
          />,
        );
      });
      const list = renderer!.root.findByType(SectionList);
      const scrollToOffset = jest.spyOn(
        renderer!.root.findByType(VirtualizedList).instance,
        'scrollToOffset',
      );
      const listHeader = list.props.ListHeaderComponent;
      const contentHeight = 72;
      expect(listHeader.props.style.paddingTop).toBe(topInset);
      const rail = renderer!.root.findByType(ContactIndexRail);
      expect(rail.props.topInset).toBe(topInset);
      await act(() => {
        listHeader.props.onLayout({
          nativeEvent: { layout: { height: topInset + contentHeight } },
        });
      });
      await act(() => {
        rail.props.onJump(1);
      });

      expect(list.props.stickySectionHeadersEnabled).toBe(false);
      expect(scrollToOffset).toHaveBeenCalledWith({
        animated: false,
        offset: contentHeight + uiDensity.sectionHeaderHeight + 20 * uiDensity.contactRowHeight,
      });
    } finally {
      await act(() => renderer?.unmount());
    }
  },
);
