import { NativeTabs } from 'expo-router/native-tabs';
import { useVerticalBarEdgeIOS } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWindowDimensions, type ImageURISource } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useProfile } from '@/hooks/use-profile';
import { useScreenshotPreviewAvatar } from '@/hooks/use-screenshot-preview-avatar';
import { TabSearchChrome } from '@/components/search/tab-search-chrome';
import { useLanguageDirection } from '@/i18n/direction';
import { formatBadgeCount } from '@/lib/badge-count';
import { isWideLayoutSize } from '@/lib/layout/wide-layout';
import { usePaneLayoutStore } from '@/stores/pane-layout.store';
import { useActiveAccount } from '@/stores/active-account.store';
import { useEffectiveColorScheme } from '@/theme';

import { NativeTabAvatar } from './NativeTabAvatar';
import { PrimaryPaneNavigationProvider } from './primary-pane-navigation';
import { useTabBadges } from './use-tab-badges';

// Solar Linear and Bold match the original app tab glyphs. Template images
// let the system tint both states and animate its Liquid Glass selection.
const icons = {
  chats: {
    default: require('../../../assets/images/tabIcons/solar/chats-linear.png'),
    selected: require('../../../assets/images/tabIcons/solar/chats-bold.png'),
  },
  contacts: {
    default: require('../../../assets/images/tabIcons/solar/contacts-linear.png'),
    selected: require('../../../assets/images/tabIcons/solar/contacts-bold.png'),
  },
  apps: {
    default: require('../../../assets/images/tabIcons/solar/apps-linear.png'),
    selected: require('../../../assets/images/tabIcons/solar/apps-bold.png'),
  },
};

// An empty UIKit badge keeps the full count badge diameter. A small dot baked
// into the contact glyph follows the native bar in every layout and gesture.
const quietContacts = {
  light: {
    ltr: {
      default: require('../../../assets/images/tabIcons/solar/quiet/contacts-light-ltr-linear.png'),
      selected: require('../../../assets/images/tabIcons/solar/quiet/contacts-light-ltr-bold.png'),
    },
    rtl: {
      default: require('../../../assets/images/tabIcons/solar/quiet/contacts-light-rtl-linear.png'),
      selected: require('../../../assets/images/tabIcons/solar/quiet/contacts-light-rtl-bold.png'),
    },
  },
  dark: {
    ltr: {
      default: require('../../../assets/images/tabIcons/solar/quiet/contacts-dark-ltr-linear.png'),
      selected: require('../../../assets/images/tabIcons/solar/quiet/contacts-dark-ltr-bold.png'),
    },
    rtl: {
      default: require('../../../assets/images/tabIcons/solar/quiet/contacts-dark-rtl-linear.png'),
      selected: require('../../../assets/images/tabIcons/solar/quiet/contacts-dark-rtl-bold.png'),
    },
  },
};

export function AppTabs() {
  const { t } = useTranslation();
  const colorScheme = useEffectiveColorScheme();
  const direction = useLanguageDirection();
  const { displayedTotalUnread, quietRequests, unreadRequests } = useTabBadges();
  const notifyQuietRequests = quietRequests && unreadRequests > 0;
  const contactsTitle = t('tabs.contacts');
  const pubkey = useActiveAccount((state) => state.activePubkey);
  const profile = useProfile(pubkey);
  const previewAvatar = useScreenshotPreviewAvatar();
  const picture = previewAvatar ?? profile?.picture;
  const avatarKey = JSON.stringify([pubkey, picture, colorScheme]);
  const [avatar, setAvatar] = useState<{ key: string; source: ImageURISource }>();
  const [searchOwner, setSearchOwner] = useState<symbol | null>(null);
  const { bottom: bottomInset } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const spansWindow = useVerticalBarEdgeIOS() !== null && isWideLayoutSize(width, height);
  const primaryWidth = usePaneLayoutStore((state) => (spansWindow ? state.primaryWidth : null));
  // Keep UIKit's tab controller full width but confine each scene to the primary pane.
  const contentStyle =
    primaryWidth === null ? undefined : { paddingEnd: Math.max(0, width - primaryWidth) };
  const onAvatarCapture = useCallback(
    (source: ImageURISource) => {
      setAvatar({ key: avatarKey, source });
    },
    [avatarKey],
  );

  return (
    <PrimaryPaneNavigationProvider>
      {pubkey ? (
        <NativeTabAvatar
          key={avatarKey}
          pubkey={pubkey}
          picture={picture}
          onCapture={onAvatarCapture}
        />
      ) : null}
      <TabSearchChrome.Provider value={{ setOwner: setSearchOwner, bottomInset }}>
        <NativeTabs hidden={searchOwner !== null} unstable_nativeProps={{ colorScheme, direction }}>
          <NativeTabs.Trigger
            contentStyle={contentStyle}
            name="index"
            disableAutomaticContentInsets
            disableScrollToTop
          >
            <NativeTabs.Trigger.Label>{t('tabs.conversations')}</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon src={icons.chats} renderingMode="template" />
            {displayedTotalUnread > 0 ? (
              <NativeTabs.Trigger.Badge>
                {formatBadgeCount(displayedTotalUnread)}
              </NativeTabs.Trigger.Badge>
            ) : null}
          </NativeTabs.Trigger>
          <NativeTabs.Trigger
            contentStyle={contentStyle}
            name="contacts"
            disableAutomaticContentInsets
            disableScrollToTop
            accessibilityLabel={
              notifyQuietRequests
                ? [contactsTitle, t('contacts.requests_title'), t('conversations.unread')].join(
                    ', ',
                  )
                : undefined
            }
          >
            <NativeTabs.Trigger.Label>{contactsTitle}</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon
              src={notifyQuietRequests ? quietContacts[colorScheme][direction] : icons.contacts}
              renderingMode={notifyQuietRequests ? 'original' : 'template'}
            />
            {!quietRequests && unreadRequests > 0 ? (
              <NativeTabs.Trigger.Badge>
                {formatBadgeCount(unreadRequests)}
              </NativeTabs.Trigger.Badge>
            ) : null}
          </NativeTabs.Trigger>
          <NativeTabs.Trigger
            contentStyle={contentStyle}
            name="explore"
            disableAutomaticContentInsets
            disableScrollToTop
          >
            <NativeTabs.Trigger.Label>{t('applications.title')}</NativeTabs.Trigger.Label>
            <NativeTabs.Trigger.Icon src={icons.apps} renderingMode="template" />
          </NativeTabs.Trigger>
          <NativeTabs.Trigger
            contentStyle={contentStyle}
            name="me"
            disableAutomaticContentInsets
            disableScrollToTop
          >
            <NativeTabs.Trigger.Label>{t('tabs.me')}</NativeTabs.Trigger.Label>
            {avatar?.key === avatarKey ? (
              <NativeTabs.Trigger.Icon src={avatar.source} renderingMode="original" />
            ) : (
              <NativeTabs.Trigger.Icon sf="person.fill" />
            )}
          </NativeTabs.Trigger>
        </NativeTabs>
      </TabSearchChrome.Provider>
    </PrimaryPaneNavigationProvider>
  );
}
