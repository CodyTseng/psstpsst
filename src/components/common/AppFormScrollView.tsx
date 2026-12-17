import { ScrollView, type ScrollViewProps } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { PageScrollView } from './PageScrollView';

import { IS_ELECTRON } from '@/lib/platform';

/** Owns focused-field visibility for full-page forms. Do not nest keyboard avoidance. */
export function AppFormScrollView({ style, ...props }: ScrollViewProps) {
  if (IS_ELECTRON) {
    return (
      <ScrollView keyboardShouldPersistTaps="handled" {...props} style={[{ flex: 1 }, style]} />
    );
  }

  return (
    <PageScrollView
      form={KeyboardAwareScrollView}
      keyboardShouldPersistTaps="handled"
      {...props}
      automaticallyAdjustKeyboardInsets={false}
      style={[{ flex: 1 }, style]}
    />
  );
}
