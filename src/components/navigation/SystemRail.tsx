import { useWindowLayout } from '@/hooks/use-window-layout';
import {
  useIsFocused,
  useNavigation,
  type NativeStackHeaderItem,
  type NativeStackHeaderItemButton,
  type NativeStackNavigationOptions,
} from 'expo-router';
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { HeaderActionMenuButtonItem } from '@/components/common/HeaderActionMenuButton';
import { useIsRTL } from '@/i18n/direction';
import { DisplayDivision, type Corner } from '@/platform/display-division';
import { iosDensity } from '@/theme/layout';
import { HeaderCorner, RailWindowTop } from '@/hooks/use-header-top-inset';
import { RestingSurfaceHidden } from '@/components/search/tab-search-chrome';
import { formatBadgeCount } from '@/lib/badge-count';

// UIKit toolbar items need template images. Match the Lucide and Solar
// artwork from the React headers, rasterized at the shared 24 pt icon size.
const artwork = {
  Share: require('../../../assets/images/toolbar/solar/Share.png'),
  PenNewSquare: require('../../../assets/images/toolbar/solar/PenNewSquare.png'),
  Refresh: require('../../../assets/images/toolbar/solar/Refresh.png'),
  InfoCircle: require('../../../assets/images/toolbar/solar/InfoCircle.png'),
  Check: require('../../../assets/images/toolbar/lucide/Check.png'),
  Ellipsis: require('../../../assets/images/toolbar/lucide/Ellipsis.png'),
  SquareCheck: require('../../../assets/images/toolbar/lucide/SquareCheck.png'),
  Square: require('../../../assets/images/toolbar/lucide/Square.png'),
  ExternalLink: require('../../../assets/images/toolbar/lucide/ExternalLink.png'),
  X: require('../../../assets/images/toolbar/lucide/X.png'),
  GalleryWide: require('../../../assets/images/toolbar/solar/GalleryWide.png'),
  ChatRound: require('../../../assets/images/toolbar/solar/ChatRound.png'),
  DownloadMinimalistic: require('../../../assets/images/toolbar/solar/DownloadMinimalistic.png'),
  Search: require('../../../assets/images/toolbar/lucide/Search.png'),
  Radar: require('../../../assets/images/toolbar/solar/Radar.png'),
  Radar2: require('../../../assets/images/toolbar/solar/Radar2.png'),
  Plus: require('../../../assets/images/toolbar/lucide/Plus.png'),
  ChevronLeft: require('../../../assets/images/toolbar/lucide/ChevronLeft.png'),
  ChevronRight: require('../../../assets/images/toolbar/lucide/ChevronRight.png'),
  UserPlus: require('../../../assets/images/toolbar/solar/UserPlus.png'),
  Scanner: require('../../../assets/images/toolbar/solar/Scanner.png'),
  Settings: require('../../../assets/images/toolbar/solar/Settings.png'),
};
type SymbolName = keyof typeof artwork;

function railIcon(name: SymbolName): NativeStackHeaderItemButton['icon'] {
  return { type: 'image', source: artwork[name], tinted: true };
}

type Action = {
  unreadDot?: boolean;
  disabled?: boolean;
  label: string;
  symbol: SymbolName;
  onPress: () => void;
};
export type RailItem =
  | Action
  | {
      label: string;
      symbol: 'Plus' | 'Ellipsis';
      /** Invalidate pending commands when the target changes in place. */
      scope?: string;
      menu: HeaderActionMenuButtonItem[];
    };

// The screens patch preserves these opaque IDs when routing native selections.
let nextRailCommandId = 0;

type RailHost = { setOptions(options: NativeStackNavigationOptions): void };
const Rail = createContext<RailHost | null>(null);

// Only the window-sized parent stack can share UIKit's rail with the native tab bar.
export function SystemRailProvider({
  children,
  overlay,
}: {
  children: ReactNode;
  overlay?: ReactNode;
}) {
  const parent = useNavigation<RailHost>();
  const { top } = useSafeAreaInsets();
  const { edge, observeCorner: portrait } = useWindowLayout();
  const rtl = useIsRTL();
  const [corner, setCorner] = useState<Corner | null>(null);
  if (!portrait && corner) setCorner(null);
  const shared =
    portrait && corner && corner.height >= iosDensity.headerHeight && corner.height >= top;
  const header = shared
    ? {
        start: rtl ? corner.right : corner.left,
        end: rtl ? corner.left : corner.right,
        height: corner.height,
      }
    : { start: 0, end: 0, height: 0 };
  return (
    <RailWindowTop.Provider value={edge ? top : null}>
      <HeaderCorner.Provider value={header}>
        <Rail.Provider value={edge && !overlay ? parent : null}>{children}</Rail.Provider>
        {overlay ? <Rail.Provider value={edge ? parent : null}>{overlay}</Rail.Provider> : null}
        {portrait && DisplayDivision ? (
          <DisplayDivision
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
            onCornerChange={({ nativeEvent: { left, right, height } }) =>
              setCorner(height ? { left, right, height } : null)
            }
          />
        ) : null}
      </HeaderCorner.Provider>
    </RailWindowTop.Provider>
  );
}

export function useSystemRail(tabRoot = false) {
  const parent = useContext(Rail);
  const { wide } = useWindowLayout();
  return !!parent && !(tabRoot && wide);
}

type Props = { onClose?: () => void; onBack?: () => void; unread?: number; items?: RailItem[] };

export function SystemRail({ onClose, onBack, unread = 0, items }: Props) {
  const parent = useContext(Rail);
  const isRTL = useIsRTL();
  const hidden = useContext(RestingSurfaceHidden);
  const focused = useIsFocused() && !hidden;
  const { t } = useTranslation();
  const commandIds = useRef(new Map<string, string>());
  const latest = useRef({ onClose, onBack, items });
  // Native items should change only with their visible configuration. Keep event
  // handlers current without rebuilding the system menu on each list update.
  useLayoutEffect(() => {
    latest.current = { onClose, onBack, items };
  });
  const close = !!onClose;
  const hasBack = !!onBack || close;
  // Menu glyphs are React elements. Only the serializable command properties
  // (including their keys) determine the native configuration.
  const appearance = JSON.stringify(items, (key, value) => (key === 'icon' ? undefined : value));
  useLayoutEffect(() => {
    if (!parent || !focused) {
      commandIds.current.clear();
      return;
    }
    // Keep IDs only for commands still present on this focused page. A sync
    // may replace Add with Remove while a Share selection is in flight.
    const nextIds = new Map<string, string>();
    const back: NativeStackHeaderItem[] = hasBack
      ? [
          {
            type: 'button',
            label: close ? t('common.close') : t('common.back'),
            icon: railIcon(close ? 'X' : isRTL ? 'ChevronRight' : 'ChevronLeft'),
            badge: !close && unread > 0 ? { value: formatBadgeCount(unread) } : undefined,
            accessibilityLabel: close
              ? t('common.close')
              : unread > 0
                ? [t('common.back'), t('chat.unread_divider'), unread].join(', ')
                : t('common.back'),
            onPress: () => (close ? latest.current.onClose?.() : latest.current.onBack?.()),
          },
        ]
      : [];
    const buttons: NativeStackHeaderItem[] = (latest.current.items ?? []).map((item, index) => {
      const icon = railIcon(item.symbol);
      if ('menu' in item) {
        const select = (key: string) => {
          const current = latest.current.items?.[index];
          if (!current || !('menu' in current) || current.symbol !== item.symbol) return;
          const action = current.menu.find((row) => row.key === key);
          if (action && !action.disabled) action.onPress();
        };
        type MenuItems = Extract<NativeStackHeaderItem, { type: 'menu' }>['menu']['items'];
        const groups: MenuItems[] = [[]];
        item.menu.forEach((entry, i) => {
          if (entry.separatorBefore && i > 0) groups.push([]);
          const command = JSON.stringify([index, item.symbol, item.scope, entry.key]);
          const menuId = commandIds.current.get(command) ?? `rail-${++nextRailCommandId}`;
          nextIds.set(command, menuId);
          const row: Extract<MenuItems[number], { type: 'action' }> & { menuId: string } = {
            menuId,
            type: 'action',
            label: entry.title,
            icon: entry.systemImage ? { type: 'sfSymbol', name: entry.systemImage } : undefined,
            state: entry.selected === undefined ? undefined : entry.selected ? 'on' : 'off',
            disabled: entry.disabled,
            destructive: entry.tone === 'danger',
            onPress: () => {
              if (commandIds.current.get(command) === menuId) select(entry.key);
            },
          };
          groups[groups.length - 1].push(row);
        });
        return {
          type: 'menu',
          label: item.label,
          icon,
          menu: {
            items:
              groups.length === 1
                ? groups[0]
                : groups.map((items) => ({
                    type: 'submenu' as const,
                    label: '',
                    inline: true,
                    items,
                  })),
          },
        };
      }
      return {
        type: 'button',
        label: item.label,
        icon,
        disabled: item.disabled,
        badge: item.unreadDot ? { value: '' } : undefined,
        accessibilityLabel: item.unreadDot
          ? [item.label, t('conversations.unread')].join(', ')
          : item.label,
        onPress: () => {
          const action = latest.current.items?.[index];
          if (action && 'onPress' in action && action.symbol === item.symbol && !action.disabled)
            action.onPress();
        },
      };
    });
    commandIds.current = nextIds;
    parent.setOptions({
      headerShown: true,
      headerTitle: '',
      headerTransparent: true,
      headerBackVisible: false,
      unstable_headerLeftItems: () => back,
      unstable_headerRightItems: () => buttons,
    } satisfies NativeStackNavigationOptions);
    return () =>
      parent.setOptions({
        headerShown: false,
        unstable_headerLeftItems: undefined,
        unstable_headerRightItems: undefined,
      });
  }, [parent, focused, close, hasBack, unread, t, appearance, isRTL]);
  return null;
}
