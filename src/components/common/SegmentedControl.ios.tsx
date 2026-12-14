import { Host, Picker, Text } from '@expo/ui/swift-ui';
import { controlSize, frame, pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import { requireNativeView, requireOptionalNativeModule } from 'expo';
import type { NativeSyntheticEvent } from 'react-native';

import { useLanguageDirection } from '@/i18n/direction';
import { uiDensity, useEffectiveColorScheme, useThemeColors } from '@/theme';

import {
  SegmentedControl as FallbackSegments,
  type SegmentedControlProps,
} from './SegmentedControlFallback';
import { useNativeGlass } from './useNativeGlass';

type GlassSegmentsProps = {
  options: SegmentedControlProps<string>['options'];
  selection: string;
  compact: boolean;
  height: number;
  maximumWidth?: number;
  onSelectionChange: (event: NativeSyntheticEvent<{ selection: string }>) => void;
};

const glassSegmentsModule = requireOptionalNativeModule<{
  usesNavigationSegments?: boolean;
  supportsIntrinsicWidthLimit?: boolean;
}>('ExpoGlassSegments');
const GlassSegments = glassSegmentsModule?.usesNavigationSegments
  ? requireNativeView<GlassSegmentsProps>('ExpoGlassSegments', 'GlassSegmentsView')
  : null;

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  compact = false,
  overContent = false,
  availableWidth,
  style,
}: SegmentedControlProps<T>) {
  const colorScheme = useEffectiveColorScheme();
  const c = useThemeColors();
  const direction = useLanguageDirection();
  const height = uiDensity.segmentedControlHeight;
  const glassAvailable = useNativeGlass();
  const useNative = !!GlassSegments && glassAvailable;
  const fitContent =
    compact &&
    (availableWidth === undefined ||
      (useNative && glassSegmentsModule?.supportsIntrinsicWidthLimit));
  const hostWidth = fitContent ? undefined : availableWidth;
  const commitSelection = (selection: string) => {
    const option = options.find((option) => option.value === selection);
    if (option) onChange(option.value);
  };

  if (compact && availableWidth !== undefined && !useNative) {
    return (
      <FallbackSegments
        value={value}
        options={options}
        onChange={onChange}
        compact
        availableWidth={availableWidth}
        deferChange={false}
        style={style}
      />
    );
  }

  return (
    <Host
      colorScheme={colorScheme}
      layoutDirection={direction === 'rtl' ? 'rightToLeft' : 'leftToRight'}
      matchContents={fitContent ? { horizontal: true } : undefined}
      modifiers={
        hostWidth === undefined ? undefined : [frame({ width: hostWidth, alignment: 'center' })]
      }
      ignoreSafeArea="all"
      style={[
        {
          height,
          width: hostWidth,
          maxWidth: availableWidth ?? '100%',
          alignSelf: compact ? 'center' : 'stretch',
        },
        overContent && { backgroundColor: c.surfaceElevated, borderRadius: height / 2 },
        style,
      ]}
    >
      {GlassSegments && glassAvailable ? (
        <GlassSegments
          options={options}
          selection={value}
          compact={compact}
          height={height}
          {...(fitContent && availableWidth !== undefined ? { maximumWidth: availableWidth } : {})}
          onSelectionChange={(event) => commitSelection(event.nativeEvent.selection)}
        />
      ) : (
        <Picker<T>
          label=""
          selection={value}
          onSelectionChange={(selection) => {
            if (selection !== value) commitSelection(selection);
          }}
          modifiers={[pickerStyle('segmented'), controlSize('large'), frame({ height })]}
        >
          {options.map(({ value: segment, label }) => (
            <Text key={segment} modifiers={[tag(segment)]}>
              {label}
            </Text>
          ))}
        </Picker>
      )}
    </Host>
  );
}
