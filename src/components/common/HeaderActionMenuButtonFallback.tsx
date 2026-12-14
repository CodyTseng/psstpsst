import { useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Button } from '@expo/ui/swift-ui';

import { useIsRTL } from '@/i18n/direction';
import { uiDensity } from '@/theme';

import { FloatingIconButton } from './FloatingIconButton';
import { HeaderActionGroup } from './HeaderActionGroup';
import { HeaderMenuGlyph } from './HeaderMenuGlyph';
import {
  HeaderActionMenu,
  type HeaderActionMenuAnchor,
  type HeaderActionMenuItem,
} from './HeaderActionMenu';

export type HeaderActionMenuButtonItem = HeaderActionMenuItem & {
  systemImage?: ComponentProps<typeof Button>['systemImage'];
};

export type HeaderActionMenuButtonProps = {
  label: string;
  items: HeaderActionMenuButtonItem[];
  symbol?: 'plus' | 'ellipsis';
  /** A separate action on the leading half of this menu's shared capsule. */
  leadingAction?: { icon: ReactNode; label: string; onPress: () => void };
  /** Use plain for a trigger inside a shared toolbar surface. */
  variant?: 'floating' | 'plain';
  /** Menu belongs to a header action at the window's trailing gutter. */
  windowEdgeInset?: number;
};

export function HeaderActionMenuButton({ leadingAction, ...props }: HeaderActionMenuButtonProps) {
  if (!leadingAction) return <AnchoredMenuButton {...props} />;

  return (
    <HeaderActionGroup>
      <FloatingIconButton
        variant="plain"
        size={uiDensity.headerActionSize}
        icon={leadingAction.icon}
        accessibilityLabel={leadingAction.label}
        onPress={leadingAction.onPress}
      />
      <AnchoredMenuButton {...props} variant="plain" />
    </HeaderActionGroup>
  );
}

function AnchoredMenuButton({
  label,
  items,
  symbol = 'plus',
  variant = 'floating',
  windowEdgeInset,
}: HeaderActionMenuButtonProps) {
  const isRTL = useIsRTL();
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const trigger = useRef<View>(null);
  const [measuredAnchor, setMeasuredAnchor] = useState<HeaderActionMenuAnchor | null>(null);
  const anchor =
    measuredAnchor && windowEdgeInset !== undefined
      ? {
          ...measuredAnchor,
          x: isRTL ? insets.left + windowEdgeInset : windowWidth - insets.right - windowEdgeInset,
        }
      : measuredAnchor;

  function open() {
    trigger.current?.measureInWindow((x, y, width, height) => {
      setMeasuredAnchor({ x: isRTL ? x : x + width, y: y + height });
    });
  }

  return (
    <View ref={trigger} collapsable={false}>
      <FloatingIconButton
        variant={variant}
        size={uiDensity.headerActionSize}
        onPress={open}
        icon={<HeaderMenuGlyph symbol={symbol} />}
        accessibilityLabel={label}
      />
      <HeaderActionMenu
        visible={anchor !== null}
        anchor={anchor}
        onClose={() => setMeasuredAnchor(null)}
        align={isRTL ? 'start' : 'end'}
        items={items}
      />
    </View>
  );
}
