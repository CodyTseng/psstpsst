import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import { StyleSheet, View, type ViewProps } from 'react-native';

import { useIsRTL } from '@/i18n/direction';
import { uiDensity, useEffectiveColorScheme } from '@/theme';

import {
  HeaderActionMenuButton as FallbackButton,
  type HeaderActionMenuButtonProps,
} from './HeaderActionMenuButtonFallback';
import { FloatingIconButton } from './FloatingIconButton';
import { HeaderActionGroup } from './HeaderActionGroup';
import { FloatingMaterial } from './FloatingMaterial';
import { HeaderMenuGlyph } from './HeaderMenuGlyph';

export type {
  HeaderActionMenuButtonItem,
  HeaderActionMenuButtonProps,
} from './HeaderActionMenuButtonFallback';

type NativeMenuProps = ViewProps & {
  label: string;
  colorScheme: 'light' | 'dark';
  glassSymbol?: 'plus' | 'ellipsis' | null;
  glassGroup?: { leadingWidth: number; rtl: boolean };
  items: {
    key: string;
    title: string;
    systemImage?: string;
    disabled?: boolean;
    destructive: boolean;
    separatorBefore?: boolean;
  }[];
  onSelect: (event: { nativeEvent: { key: string } }) => void;
};

const nativeModule = requireOptionalNativeModule<{
  supportsGlassTrigger?: boolean;
  supportsGlassGroup?: boolean;
}>('ExpoHeaderMenu');
const NativeMenu = nativeModule
  ? requireNativeViewManager<NativeMenuProps>('ExpoHeaderMenu')
  : null;

export function HeaderActionMenuButton({
  label,
  items,
  symbol = 'plus',
  variant = 'floating',
  windowEdgeInset,
  leadingAction,
}: HeaderActionMenuButtonProps) {
  const size = uiDensity.headerActionSize;
  const scheme = useEffectiveColorScheme();
  const rtl = useIsRTL();

  if (!NativeMenu || items.some((item) => item.selected !== undefined)) {
    return (
      <FallbackButton
        label={label}
        items={items}
        symbol={symbol}
        variant={variant}
        windowEdgeInset={windowEdgeInset}
        leadingAction={leadingAction}
      />
    );
  }

  if (leadingAction && !nativeModule?.supportsGlassGroup) {
    return (
      <HeaderActionGroup>
        <FloatingIconButton
          variant="plain"
          size={size}
          icon={leadingAction.icon}
          accessibilityLabel={leadingAction.label}
          onPress={leadingAction.onPress}
        />
        <HeaderActionMenuButton
          label={label}
          items={items}
          symbol={symbol}
          variant="plain"
          windowEdgeInset={windowEdgeInset}
        />
      </HeaderActionGroup>
    );
  }

  const glassSymbol =
    nativeModule?.supportsGlassTrigger && (leadingAction || variant === 'floating')
      ? symbol
      : undefined;
  const leadingSlot = { width: size, height: size, start: 0 } as const;
  return (
    <View
      style={{
        width: leadingAction ? size * 2 : size,
        height: size,
        direction: rtl ? 'rtl' : 'ltr',
      }}
    >
      {!glassSymbol && variant === 'floating' ? <FloatingMaterial /> : null}
      {glassSymbol ? null : (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.glyph]}>
          <HeaderMenuGlyph symbol={symbol} />
        </View>
      )}
      <NativeMenu
        style={StyleSheet.absoluteFill}
        label={label}
        colorScheme={scheme}
        {...(nativeModule?.supportsGlassTrigger ? { glassSymbol: glassSymbol ?? null } : {})}
        {...(nativeModule?.supportsGlassGroup && leadingAction
          ? { glassGroup: { leadingWidth: size, rtl } }
          : {})}
        items={items.map(({ key, title, systemImage, disabled, tone, separatorBefore }) => ({
          key,
          title,
          systemImage,
          disabled,
          destructive: tone === 'danger',
          separatorBefore,
        }))}
        onSelect={({ nativeEvent }) => {
          const item = items.find(({ key }) => key === nativeEvent.key);
          if (item && !item.disabled) item.onPress();
        }}
      >
        {leadingAction ? (
          <View
            collapsable={false}
            pointerEvents="none"
            accessibilityElementsHidden
            style={[styles.leadingSlot, styles.glyph, leadingSlot]}
          >
            {leadingAction.icon}
          </View>
        ) : null}
      </NativeMenu>
      {leadingAction ? (
        <View style={[styles.leadingSlot, leadingSlot]}>
          <FloatingIconButton
            variant="plain"
            size={size}
            icon={null}
            accessibilityLabel={leadingAction.label}
            onPress={leadingAction.onPress}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  leadingSlot: { position: 'absolute', top: 0 },
  glyph: { alignItems: 'center', justifyContent: 'center' },
});
