import { useNavigation } from 'expo-router';
import { usePrimaryPaneFocused } from '@/hooks/use-primary-pane-focused';
import { UserPlus } from '@solar-icons/react-native/category/users/Linear/UserPlus';
import { UsersGroupRounded as UsersGroup } from '@solar-icons/react-native/category/users/Linear/UsersGroupRounded';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Keyboard, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppScreen } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { FloatingIconButton } from '@/components/common/FloatingIconButton';
import { IdentityListItem } from '@/components/common/IdentityListItem';
import { NotificationDot } from '@/components/common/NotificationDot';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { buildScreenshotConversations } from '@/components/marketing/screenshot-preview-data';
import { usePrimaryPaneNavigation } from '@/components/navigation/primary-pane-navigation';
import {
  ContactSectionList,
  type ContactSectionListHandle,
} from '@/components/contacts/ContactSectionList';
import { ContactListItem } from '@/components/conversation/ContactListItem';
import { HeaderSearchButton } from '@/components/search/HeaderSearchButton';
import { useTabSearchField } from '@/components/search/tab-search-state';
import { PageSearch } from '@/components/search/PageSearch';
import { useContactEntries, type ContactEntry } from '@/hooks/use-contact-entries';
import { useHasUnreadRequests } from '@/hooks/use-conversations';
import { compareContactIndexes, getContactIndex } from '@/lib/contacts/contact-index';
import { getTabBarBottomClearance } from '@/lib/layout/bottom-chrome';
import { syncPersonalConfigs } from '@/services/relay/personal-configs.service';
import { useScreenshotPreviewStore } from '@/stores/screenshot-preview.store';
import { useActiveAccount } from '@/stores/active-account.store';
import { radius, spacing, uiDensity, useThemeColors } from '@/theme';

export default function Contacts() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const insets = useSafeAreaInsets();
  const bottomClearance = getTabBarBottomClearance(insets.bottom) + spacing.lg;
  const topClearance = useScreenHeaderClearance();
  const accountPubkey = useActiveAccount((s) => s.activePubkey);
  const preview = useScreenshotPreviewStore((state) => state.enabled);
  const previewAnchor = useScreenshotPreviewStore((state) => state.timelineAnchorMs);
  const real = useContactEntries(preview ? null : accountPubkey);
  const selfName = t('conversations.note_to_self');
  const previewConversations = useMemo(
    () => (preview ? buildScreenshotConversations(previewAnchor) : []),
    [preview, previewAnchor],
  );
  const previewEntries = useMemo<ContactEntry[]>(() => {
    if (!preview) return [];
    const entries: ContactEntry[] = previewConversations.map(({ pubkey, name, picture }) => ({
      pubkey,
      displayName: name,
      secondaryName: null,
      picture,
      hasResolvedName: true,
      index: getContactIndex(name, true),
    }));
    if (accountPubkey) {
      entries.push({
        pubkey: accountPubkey,
        displayName: selfName,
        secondaryName: null,
        picture: null,
        hasResolvedName: true,
        index: getContactIndex(selfName, true),
      });
    }
    return entries.sort((a, b) => compareContactIndexes(a.index, b.index));
  }, [accountPubkey, preview, previewConversations, selfName]);
  const entries = preview ? previewEntries : real.entries;
  const loaded = preview || real.loaded;
  const selfEntry = entries.find((entry) => entry.pubkey === accountPubkey);
  const contactEntries = useMemo(
    () => entries.filter((entry) => entry.pubkey !== accountPubkey),
    [accountPubkey, entries],
  );
  const hasUnreadRequests = useHasUnreadRequests(preview ? '' : (accountPubkey ?? ''));
  const focused = usePrimaryPaneFocused();
  const navigation = useNavigation();
  const groupedListRef = useRef<ContactSectionListHandle>(null);
  const { open: openInDetailPane, selection } = usePrimaryPaneNavigation();

  // Pull the personal config batch on mount so contacts added on other devices
  // appear here (TTL-gated, so a fresh cache costs zero network). Best-effort —
  // failures leave the local list untouched.
  useEffect(() => {
    if (!accountPubkey || preview) return;
    void syncPersonalConfigs(accountPubkey).catch(() => {});
  }, [accountPubkey, preview]);

  const [query, setQuery] = useTabSearchField('contactsQuery', '');
  const [searchActive, setSearchActive] = useTabSearchField('contactsActive', false);
  const addContact = () => {
    if (!preview) openInDetailPane('/add-contact');
  };
  const openSearch = useCallback(() => setSearchActive(true), [setSearchActive]);
  const exitSearch = useCallback(() => {
    setQuery('');
    setSearchActive(false);
    Keyboard.dismiss();
  }, [setQuery, setSearchActive]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return entries.filter(
      (e) =>
        e.displayName.toLowerCase().includes(q) ||
        (e.secondaryName?.toLowerCase().includes(q) ?? false),
    );
  }, [query, entries]);

  useEffect(() => {
    const onTabPress = navigation.addListener('tabPress' as never, () => {
      // The press that switches into this tab also fires `tabPress`; only a
      // re-press of the already-selected tab scrolls to top.
      const tabState = navigation.getState();
      const selectedTab = tabState?.index != null ? tabState.routes[tabState.index] : undefined;
      if (selectedTab?.name !== 'contacts') return;
      if (searchActive) {
        exitSearch();
        return;
      }
      groupedListRef.current?.scrollToTop(true);
    });
    return onTabPress;
  }, [navigation, searchActive, exitSearch]);

  function openChat(pubkey: string) {
    if (!accountPubkey) return;
    if (preview) {
      const item = previewConversations.find((conversation) => conversation.pubkey === pubkey);
      if (item) openInDetailPane(`/chat/${item.pubkey}?preview=${item.id}`);
      return;
    }
    // conversation_key is just the counterparty pubkey.
    openInDetailPane(`/chat/${encodeURIComponent(pubkey)}`);
  }

  return (
    <PageSearch
      active={searchActive}
      focused={focused}
      tab
      query={query}
      onChangeText={setQuery}
      placeholder={t('search.contacts_placeholder')}
      onActivate={openSearch}
      onClose={exitSearch}
      renderResults={(footer, topClearance) =>
        filtered ? (
          <FlatList
            data={filtered}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingTop: topClearance }}
            keyExtractor={(item) => item.pubkey}
            renderItem={({ item }) => (
              <ContactListItem
                counterpartyPubkey={item.pubkey}
                displayName={item.displayName}
                secondaryName={item.secondaryName}
                picture={item.picture}
                liveDataEnabled={!preview}
                onPress={() => openChat(item.pubkey)}
              />
            )}
            ListEmptyComponent={
              <View style={{ paddingTop: 48, alignItems: 'center' }}>
                <AppText variant="body" tone="muted">
                  {t('search.empty')}
                </AppText>
              </View>
            }
            ListFooterComponent={footer}
          />
        ) : null
      }
    >
      <AppScreen
        edges={[]}
        floatingTabBar
        floatingHeader={
          <ScreenHeader
            tabRoot
            title={t('tabs.contacts')}
            railItems={
              hasUnreadRequests
                ? undefined
                : [
                    {
                      label: t('search.contacts_placeholder'),
                      symbol: 'Search',
                      onPress: openSearch,
                    },
                    { label: t('contacts.add'), symbol: 'UserPlus', onPress: addContact },
                  ]
            }
            right={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <HeaderSearchButton label={t('search.contacts_placeholder')} onPress={openSearch} />
                <View>
                  <FloatingIconButton
                    size={uiDensity.headerActionSize}
                    onPress={addContact}
                    icon={<UserPlus size={uiDensity.headerActionIconSize} color={c.text} />}
                    accessibilityLabel={t('contacts.add')}
                  />
                  {hasUnreadRequests ? (
                    <NotificationDot
                      style={{ position: 'absolute', top: 5, end: 5, pointerEvents: 'none' }}
                    />
                  ) : null}
                </View>
              </View>
            }
          />
        }
      >
        {!loaded ? (
          // Blank until the local query resolves (fast); a quiet blank, not a
          // skeleton (DESIGN §11). There's no empty state — your own entry
          // is always present, so the list is never empty.
          <View style={{ flex: 1 }} />
        ) : (
          <ContactSectionList
            ref={groupedListRef}
            entries={contactEntries}
            liveDataEnabled={!preview}
            onSelect={openChat}
            contentTopInset={topClearance}
            ListHeaderComponent={
              <View
                style={{
                  paddingTop: spacing.sm,
                  paddingBottom: spacing.sm,
                }}
              >
                <IdentityListItem
                  leading={
                    <View
                      style={{
                        width: uiDensity.contactAvatarSize,
                        height: uiDensity.contactAvatarSize,
                        borderRadius: radius.full,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: c.surfaceMuted,
                      }}
                    >
                      <UsersGroup size={uiDensity.headerActionIconSize} color={c.text} />
                    </View>
                  }
                  title={t('group.list_title')}
                  onPress={() => {
                    if (!preview) openInDetailPane('/groups');
                  }}
                  active={selection.contactsItem === 'groups'}
                />
                {selfEntry ? (
                  <ContactListItem
                    counterpartyPubkey={selfEntry.pubkey}
                    displayName={selfEntry.displayName}
                    liveDataEnabled={!preview}
                    onPress={() => openChat(selfEntry.pubkey)}
                  />
                ) : null}
              </View>
            }
            contentBottomInset={bottomClearance}
          />
        )}
      </AppScreen>
    </PageSearch>
  );
}
