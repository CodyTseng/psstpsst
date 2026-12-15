import {
  useIsFocused,
  useNavigation,
  type NativeStackHeaderItem,
  type NativeStackHeaderItemButton,
  type NativeStackNavigationOptions,
} from 'expo-router';
import { useVerticalBarEdgeIOS } from 'expo-status-bar';
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, useWindowDimensions } from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useIsRTL } from '@/i18n/direction';
import { IS_IPHONE } from '@/lib/platform';
import { DisplayDivision, type Corner } from '@/platform/display-division';
import { iosDensity } from '@/theme/layout';
import { HeaderCorner, RailWindowTop } from '@/hooks/use-header-top-inset';
import { RestingSurfaceHidden } from '@/components/search/tab-search-chrome';
import { formatBadgeCount } from '@/lib/badge-count';
import { hasRoomForTwoPanes, isWideLayoutSize } from '@/lib/layout/wide-layout';

// UIKit toolbar items need template images. Match the Lucide and Solar
// artwork from the React headers, rasterized at the shared 24 pt icon size.
const artwork = {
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

type Action = { label: string; symbol: SymbolName; onPress: () => void };
type MenuAction = Pick<Action, 'label' | 'onPress'> & {
  systemImage?: Extract<NativeStackHeaderItemButton['icon'], { type: 'sfSymbol' }>['name'];
};
export type RailItem = Action | { label: string; symbol: SymbolName; menu: MenuAction[] };

type RailHost = { setOptions(options: NativeStackNavigationOptions): void };
const Rail = createContext<RailHost | null>(null);

// Only the window-sized parent stack can share UIKit's rail with the native tab bar.
export function SystemRailProvider({ children }: { children: ReactNode }) {
  const parent = useNavigation<RailHost>();
  const edge = useVerticalBarEdgeIOS();
  const { top } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const rtl = useIsRTL();
  const portrait = IS_IPHONE && !edge && height > width && hasRoomForTwoPanes(width, height);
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
        <Rail.Provider value={edge ? parent : null}>{children}</Rail.Provider>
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
  const { width, height } = useWindowDimensions();
  return !!parent && !(tabRoot && isWideLayoutSize(width, height));
}

type Props = { onBack?: () => void; unread?: number; items?: RailItem[] };

export function SystemRail({ onBack, unread = 0, items }: Props) {
  const parent = useContext(Rail);
  const isRTL = useIsRTL();
  const hidden = useContext(RestingSurfaceHidden);
  const focused = useIsFocused() && !hidden;
  const { t } = useTranslation();
  const latest = useRef({ onBack, items });
  // Native items should change only with their visible configuration. Keep event
  // handlers current without rebuilding the system menu on each list update.
  useLayoutEffect(() => {
    latest.current = { onBack, items };
  });
  const hasBack = !!onBack;
  const appearance = JSON.stringify(items);
  useLayoutEffect(() => {
    if (!parent || !focused) return;
    const back: NativeStackHeaderItem[] = hasBack
      ? [
          {
            type: 'button',
            label: t('common.back'),
            icon: railIcon(isRTL ? 'ChevronRight' : 'ChevronLeft'),
            badge: unread > 0 ? { value: formatBadgeCount(unread) } : undefined,
            accessibilityLabel:
              unread > 0
                ? [t('common.back'), t('chat.unread_divider'), unread].join(', ')
                : t('common.back'),
            onPress: () => latest.current.onBack?.(),
          },
        ]
      : [];
    const buttons: NativeStackHeaderItem[] = (latest.current.items ?? []).map((item, index) => {
      const icon = railIcon(item.symbol);
      if ('menu' in item) {
        return {
          type: 'menu',
          label: item.label,
          icon,
          menu: {
            items: item.menu.map((entry, i) => ({
              type: 'action',
              label: entry.label,
              icon: entry.systemImage ? { type: 'sfSymbol', name: entry.systemImage } : undefined,
              onPress: () => {
                const action = latest.current.items?.[index];
                if (action && 'menu' in action) action.menu[i]?.onPress();
              },
            })),
          },
        };
      }
      return {
        type: 'button',
        label: item.label,
        icon,
        onPress: () => {
          const action = latest.current.items?.[index];
          if (action && 'onPress' in action) action.onPress();
        },
      };
    });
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
  }, [parent, focused, hasBack, unread, t, appearance, isRTL]);
  return null;
}
