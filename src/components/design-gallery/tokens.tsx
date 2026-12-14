import { View } from 'react-native';

import { AppText } from '@/components/common/AppText';
import {
  iconSize,
  iconStrokeWidth,
  radius,
  spacing,
  typography,
  uiDensity,
  useThemeColors,
  type TextVariant,
} from '@/theme';

import type { GalleryExample } from './examples';

function Colours() {
  const c = useThemeColors();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
      {Object.entries(c).map(([name, color]) => (
        <View key={name} style={{ flexBasis: 130, flexGrow: 1, gap: spacing.xs }}>
          <View
            style={{
              height: spacing['2xl'],
              borderRadius: radius.sm,
              backgroundColor: color,
              borderWidth: 1,
              borderColor: c.border,
            }}
          />
          <AppText variant="caption" selectable>
            {name}
          </AppText>
          <AppText variant="code" tone="muted" selectable>
            {color}
          </AppText>
        </View>
      ))}
    </View>
  );
}

function Typography() {
  return (
    <>
      {(Object.keys(typography) as TextVariant[]).map((variant) => (
        <View key={variant}>
          <AppText variant={variant}>{variant}</AppText>
          <AppText variant="caption" tone="muted" selectable>
            {`${typography[variant].fontSize} / ${typography[variant].lineHeight} · ${typography[variant].weight}`}
          </AppText>
        </View>
      ))}
    </>
  );
}

const measures = {
  spacing,
  radius,
  iconSize,
  iconStrokeWidth,
  uiDensity: {
    headerHeight: uiDensity.headerHeight,
    headerActionSize: uiDensity.headerActionSize,
    headerActionIconSize: uiDensity.headerActionIconSize,
    inputHeight: uiDensity.inputHeight,
  },
};

function Measures({ name }: { name: keyof typeof measures }) {
  const c = useThemeColors();
  return (
    <>
      {Object.entries(measures[name]).map(([key, value]) => (
        <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          {name === 'spacing' ? (
            <View style={{ width: value, height: spacing.sm, backgroundColor: c.accent }} />
          ) : null}
          {name === 'radius' ? (
            <View
              style={{
                width: uiDensity.headerActionSize * 2,
                height: uiDensity.headerActionSize,
                borderRadius: value,
                backgroundColor: c.accentSoft,
                borderColor: c.accent,
                borderWidth: 1,
              }}
            />
          ) : null}
          <AppText variant="code" selectable>{`${key}  ${value}`}</AppText>
        </View>
      ))}
    </>
  );
}

export const tokenExamples: readonly GalleryExample[] = [
  { title: 'design_gallery.colors', names: ['useThemeColors'], Example: Colours },
  { title: 'design_gallery.typography', names: ['typography', 'AppText'], Example: Typography },
  {
    title: 'design_gallery.spacing',
    names: ['spacing'],
    Example: () => <Measures name="spacing" />,
  },
  { title: 'design_gallery.radius', names: ['radius'], Example: () => <Measures name="radius" /> },
  {
    title: 'design_gallery.icons',
    names: ['iconSize', 'iconStrokeWidth'],
    Example: () => (
      <>
        <Measures name="iconSize" />
        <Measures name="iconStrokeWidth" />
      </>
    ),
  },
  {
    title: 'design_gallery.dimensions',
    names: ['uiDensity'],
    Example: () => <Measures name="uiDensity" />,
  },
];
