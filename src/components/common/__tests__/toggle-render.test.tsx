import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { Host } from '@expo/ui';
import { Toggle as NativeToggle } from '@expo/ui/swift-ui';

import { FloatingMaterial } from '../FloatingMaterial';
import { InteractivePressable } from '../InteractivePressable';
import { Toggle as IOSToggle } from '../Toggle.ios';
import { uiDensity } from '@/theme';

jest.mock('@expo/ui', () => ({ Host: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@expo/ui/swift-ui', () => ({ Toggle: () => null }));
jest.mock('@expo/ui/swift-ui/modifiers', () => ({
  accessibilityHidden: (hidden: boolean) => ({ hidden }),
  disabled: (disabled: boolean) => ({ disabled }),
  fixedSize: () => ({}),
  labelsHidden: () => ({}),
  toggleStyle: (style: string) => ({ style }),
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: jest.requireActual('react-native').View },
  interpolate: (value: number, _input: number[], output: number[]) => output[value],
  interpolateColor: (value: number, _input: number[], output: string[]) => output[value],
  useAnimatedStyle: (resolve: () => object) => resolve(),
  useSharedValue: (value: number) => ({ value }),
  withTiming: (value: number) => value,
}));

jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue' }) => unknown) => selector({ accent: 'blue' }),
}));

const { Toggle } = jest.requireActual<typeof import('../Toggle')>('../Toggle.tsx');

describe('Toggle material', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
  });

  it.each([false, true])(
    'keeps one material track and switch semantics when checked is %s',
    (checked) => {
      const onValueChange = jest.fn();
      act(() => {
        renderer = create(
          <Toggle
            value={checked}
            onValueChange={onValueChange}
            accessibilityLabel="Notifications"
          />,
        );
      });
      const track = renderer!.root.findByType(FloatingMaterial).parent!;
      expect(StyleSheet.flatten(track.props.style)).toMatchObject({
        width: uiDensity.toggleTrackWidth,
        height: uiDensity.toggleTrackHeight,
      });
      const pressable = renderer!.root.findByType(InteractivePressable);
      expect(pressable.props.accessibilityState.checked).toBe(checked);
      act(() => {
        pressable.props.onPress();
      });
      expect(onValueChange).toHaveBeenCalledWith(!checked);
    },
  );

  it('keeps the track visible when disabled or owned by a parent row', () => {
    act(() => {
      renderer = create(
        <Toggle value disabled onValueChange={jest.fn()} accessibilityLabel="Notifications" />,
      );
    });
    expect(renderer!.root.findByType(FloatingMaterial)).toBeDefined();
    expect(renderer!.root.findByType(InteractivePressable).props.disabled).toBe(true);
    act(() => {
      renderer!.update(<Toggle value />);
    });
    expect(renderer!.root.findByType(FloatingMaterial)).toBeDefined();
    expect(renderer!.root.findAllByType(InteractivePressable)).toHaveLength(0);
  });

  it('uses the native iOS switch and leaves passive interaction with the row', () => {
    const onValueChange = jest.fn();
    act(() => {
      renderer = create(
        <IOSToggle value accessibilityLabel="Notifications" onValueChange={onValueChange} />,
      );
    });
    const host = () => renderer!.root.findByType(Host);
    const nativeSwitch = () => renderer!.root.findByType(NativeToggle);
    expect(nativeSwitch().props).toMatchObject({ label: 'Notifications', isOn: true });
    expect(host().props).toMatchObject({ matchContents: true, pointerEvents: undefined });
    act(() => {
      nativeSwitch().props.onIsOnChange(false);
    });
    expect(onValueChange).toHaveBeenCalledWith(false);
    act(() => {
      renderer!.update(<IOSToggle value disabled />);
    });
    expect(host().props.pointerEvents).toBe('none');
    expect(nativeSwitch().props.onIsOnChange).toBeUndefined();
    expect(nativeSwitch().props.modifiers).toEqual(
      expect.arrayContaining([{ hidden: true }, { disabled: true }]),
    );
  });
});
